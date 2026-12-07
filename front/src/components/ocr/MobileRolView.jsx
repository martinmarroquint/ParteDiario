// src/components/ocr/MobileRolView.jsx
// VISTA MOVIL v4
// - Cada toque se guarda por la cola de guardado (colaGuardado): nunca se
//   pierde un cambio, ultimo valor gana, reintento automatico y persistencia
//   local hasta que el servidor confirma.
// - Tiempo real: long-poll (tiempoReal) aplica al instante lo que cambian
//   otros usuarios sin pisar lo que se esta editando.
// - Admin: filtro por area, menu de acciones y estado de guardado visible.

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Search, X, ChevronLeft, ChevronRight, Save,
  CheckCircle2, AlertTriangle, Clock, User, Loader2, Shield, FileText, Inbox,
  History, RefreshCw, XCircle, Square, CheckSquare, Trash2,
  ArrowRightLeft, Key, UserCog, MoreVertical, CloudOff, Cloud, LogOut, Printer
} from 'lucide-react';
import {
  TURNO_MAP, NOMBRE_A_CODIGO, HOJA_CAMBIOS, MESES, ANIOS, COLOR_PRIMARIO,
  DEFAULT_GOOGLE_CONFIG, postToAppsScript, readSheet, getSheetMetadata,
  ordenarPersonalPorGrado, esPersonalCivil,
  soloHojasMes, hojaInicialParaArea, hojaDelMesActual,
  nombreHoja, parseHoja, aniosDeHojas, mesesDeAnio, hojaVecina, hojaParaAnio,
  valorACodigo, codigoATexto
} from './constantes';
import { colaGuardado } from './services/colaGuardado';
import { escucharCambios } from './services/tiempoReal';
import ModalCambioTurno from './ModalCambioTurno';
import ModalHistorial from './ModalHistorial';
import ModalSolicitudCambioTurno from './ModalSolicitudCambioTurno';
import ModalDescansoMedico from './ModalDescansoMedico';
import PanelControlAdmin from './PanelControlAdmin';
import ModalFrancosInvalidos from './ModalFrancosInvalidos';
import ImpresionRol from './ImpresionRol';
import ModalCambiarPassword from './auth/ModalCambiarPassword';
import PanelAdminUsuariosOCR from './admin/PanelAdminUsuariosOCR';
import apiClient from './services/apiClient';
import { descansosService } from './services/descansosService';
import { useFrancosInvalidos, useFrancosStats } from './hooks/useFrancosInvalidos';

const STORAGE_ESTADOS = 'ocr_estados_areas';
const STORAGE_FILTRO_AREA = 'ocr_movil_filtro_area';
const STORAGE_SESION = 'ocr_sesion_activa';

const formatearFechaHistorial = (valor) => {
  if (!valor) return '-';
  if (typeof valor === 'number') {
    const f = new Date(Math.round((valor - 25569) * 86400 * 1000));
    if (!isNaN(f.getTime())) return f.toLocaleDateString('es-PE');
  }
  const s = String(valor).trim();
  if (s.includes('T')) {
    const f = new Date(s);
    if (!isNaN(f.getTime())) return f.toLocaleDateString('es-PE');
  }
  return s;
};

const guardarSesion = (mes, anio) => {
  try {
    const s = JSON.parse(sessionStorage.getItem(STORAGE_SESION) || '{}');
    s.mes = mes; s.anio = anio;
    sessionStorage.setItem(STORAGE_SESION, JSON.stringify(s));
  } catch { void 0; }
};

/**
 * Semana de calendario (Domingo..Sabado) numero `semana` del mes de `fechaBase`.
 * Devuelve 7 posiciones: null para los dias que caen en otro mes, asi cada
 * dia queda bajo la letra correcta (antes la semana 1 era siempre 1..7 y, si
 * el mes empezaba en martes, el dia 1 aparecia bajo la "D").
 */
const getSlotsSemana = (fechaBase, semana) => {
  const dias = [];
  const inicio = new Date(fechaBase.getFullYear(), fechaBase.getMonth(), 1);
  inicio.setDate(1 - inicio.getDay() + semana * 7);
  const mesActual = fechaBase.getMonth();
  for (let i = 0; i < 7; i++) {
    const fecha = new Date(inicio);
    fecha.setDate(fecha.getDate() + i);
    if (fecha.getMonth() !== mesActual) { dias.push(null); continue; }
    dias.push({
      fecha: `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}-${String(fecha.getDate()).padStart(2, '0')}`,
      dia: fecha.getDate(),
      diaSemana: fecha.getDay(),
      esFinDeSemana: fecha.getDay() === 0 || fecha.getDay() === 6,
      esHoy: fecha.toDateString() === new Date().toDateString()
    });
  }
  return dias;
};

/** Semana (0..) que contiene el dia de hoy si el mes es el actual; si no, 0. */
const semanaInicial = (mes, anio) => {
  const hoy = new Date();
  if (hoy.getMonth() + 1 !== mes || hoy.getFullYear() !== anio) return 0;
  const primerDow = new Date(anio, mes - 1, 1).getDay();
  return Math.floor((hoy.getDate() - 1 + primerDow) / 7);
};

const DIAS_SEMANA_NOMBRES = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
const DIAS_SEMANA_COMPLETOS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

const columnaLetra = (numero) => {
  let letra = ''; let n = numero;
  while (n >= 0) { letra = String.fromCharCode(65 + (n % 26)) + letra; n = Math.floor(n / 26) - 1; }
  return letra;
};

// ============================================
// COMPONENTE
// ============================================
/** true si la fila del rol corresponde al propio usuario (por DNI o, si no, por nombre). */
const esFilaPropia = (persona, usuario) => {
  if (!persona || !usuario) return false;
  const dni = String(usuario.dni || '').trim();
  if (dni && String(persona.dni || '').trim() === dni) return true;
  const nombre = String(usuario.nombre || '').trim().toLowerCase();
  return !!nombre && String(persona.nombre || '').trim().toLowerCase() === nombre;
};

// ============================================
// TARJETA DE UN TRABAJADOR (memorizada)
// ============================================
// Solo se vuelve a dibujar si cambian SUS turnos, la semana o su seleccion:
// con cientos de personas en pantalla (admin) cada toque queda instantaneo.
const FilaEmpleado = React.memo(function FilaEmpleado({
  emp, turnosEmp, slots, celdasModificadas, seleccionado, francosInvalidos,
  rolHabilitado, esAdmin, onToggle, onDia, onKey, onCambio,
}) {
  let horasSemana = 0;
  slots.forEach(d => { if (d) { const t = TURNO_MAP[turnosEmp?.[d.dia] || '']; if (t?.horas) horasSemana += t.horas; } });
  return (
    <div data-empleado-id={emp.id} className={`bg-white rounded-2xl border shadow-sm overflow-hidden ${francosInvalidos ? 'border-red-300 ring-1 ring-red-200' : ''} ${seleccionado ? 'border-emerald-400 ring-2 ring-emerald-200' : ''}`}>
      <div className="px-3 py-2.5 flex items-center justify-between border-b border-gray-50">
        {rolHabilitado && (
          <button onClick={() => onToggle(emp.id)} aria-label="Seleccionar" className={`p-2 rounded-lg flex-shrink-0 transition-colors mr-1 ${seleccionado ? 'bg-emerald-100 text-emerald-600' : 'text-gray-300'}`}>
            {seleccionado ? <CheckSquare className="w-5 h-5" /> : <Square className="w-5 h-5" />}
          </button>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold text-gray-500 uppercase truncate">{emp.grado}{esAdmin && emp.area ? ` · ${emp.area}` : ''}</p>
          <p className="text-sm font-bold text-gray-800 truncate">{emp.nombre}</p>
          {emp.dni && <p className="text-[10px] text-gray-400">DNI: {emp.dni}</p>}
        </div>
        <div className="flex items-center gap-1 flex-shrink-0 ml-2">
          <div className="text-right"><p className="text-lg font-bold" style={{ color: COLOR_PRIMARIO }}>{horasSemana}h</p><p className="text-[10px] text-gray-400 -mt-1">sem</p></div>
          {esAdmin && <button onClick={(e) => { e.stopPropagation(); onCambio(emp); }} className="p-2 hover:bg-amber-50 rounded-lg transition-colors active:scale-90" title="Registrar cambio con historial" aria-label="Registrar cambio"><FileText className="w-4 h-4 text-amber-500" /></button>}
        </div>
      </div>
      <div className="px-3 py-2.5">
        <div className="grid grid-cols-7 gap-1 mb-1">
          {DIAS_SEMANA_NOMBRES.map((d, i) => (<div key={i} className={`text-center text-[10px] font-semibold ${i === 0 || i === 6 ? 'text-gray-300' : 'text-gray-400'}`}>{d}</div>))}
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {slots.map((d, i) => {
            if (!d) return <div key={`vacio-${i}`} className="aspect-square" />;
            const codigo = turnosEmp?.[d.dia] || '';
            const turno = TURNO_MAP[codigo];
            const infoMod = celdasModificadas.get(`${emp.id}-${d.dia}`);
            return (
              <button
                key={d.fecha}
                data-celda={`${emp.id}-${d.dia}`}
                onClick={() => onDia(emp.id, d.fecha)}
                onKeyDown={(e) => onKey(e, emp.id, d.dia)}
                disabled={!rolHabilitado}
                style={{ backgroundColor: turno?.color || '#f9fafb', color: turno?.texto || '#94a3b8', touchAction: 'manipulation' }}
                className={`group/celda relative aspect-square rounded-xl flex flex-col items-center justify-center text-[11px] font-bold select-none ${d.esHoy ? 'ring-2 ring-emerald-500 ring-offset-1' : ''} ${d.esFinDeSemana && !codigo ? 'opacity-50' : ''} ${!rolHabilitado ? 'opacity-60' : 'active:scale-90 transition-transform'}`}>
                {infoMod && (
                  <>
                    <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 bg-emerald-500 rounded-full shadow-[0_0_3px_rgba(16,185,129,0.6)]" />
                    <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2 py-1.5 bg-gray-900 text-white text-[9px] rounded-lg shadow-xl opacity-0 invisible group-hover/celda:opacity-100 group-hover/celda:visible transition-all duration-200 pointer-events-none z-[9999] whitespace-nowrap border border-gray-700">
                      <div className="flex items-center gap-1.5">
                        <span className={`w-1.5 h-1.5 rounded-full ${infoMod.tipo === 'solicitud' ? 'bg-blue-400' : 'bg-emerald-400'}`} />
                        <span className="text-gray-400 line-through">{infoMod.turnoAnterior || infoMod.valorAnterior || '·'}</span>
                        <span className="text-gray-500">→</span>
                        <span className="font-semibold text-white">{infoMod.turnoNuevo || infoMod.valorNuevo || '·'}</span>
                      </div>
                    </div>
                  </>
                )}
                <span className="text-[10px] leading-none">{d.dia}</span>
                <span className="text-[10px] font-bold leading-none mt-0.5">{codigo || '·'}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
});

const MobileRolView = ({
  areaAsignada,
  responsable,
  esAdmin,
  esVisualizador: esVisualizadorProp = false,
  onSalir,
  onAbrirCambiosTurno,
  todasLasAreas = [],
  medicos = [],
  user = null,
  esUsuario = false,
  esJefe = false,
  pendingSolicitudesCount = 0,
  pendingMesaPartesCount = 0,
  onAbrirMesaPartes = null,
  esTramite = false
}) => {
  // Rol efectivo derivado de `roles`, no solo del flag de sesion.
  const esVisualizador = esVisualizadorProp || (
    Array.isArray(user?.roles) &&
    user.roles.includes(6) &&
    !user.roles.some(r => r !== 6)
  );
  // ============================================
  // REFS PARA CONTROL DE CARGA
  // ============================================
  // Inyectar estilos globales una sola vez
  useEffect(() => {
    if (document.getElementById('mobile-rol-styles')) return;
    const style = document.createElement('style');
    style.id = 'mobile-rol-styles';
    style.textContent = `
      .scrollbar-hide::-webkit-scrollbar { display: none; }
      .scrollbar-hide { -ms-overflow-style: none; scrollbar-width: none; }
      .safe-area-bottom { padding-bottom: env(safe-area-inset-bottom, 0px); }
      @keyframes slide-down { from { transform: translateY(-100%); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
      .animate-slide-down { animation: slide-down 0.3s ease-out; }
    `;
    document.head.appendChild(style);
    return () => {
      const el = document.getElementById('mobile-rol-styles');
      if (el) el.remove();
    };
  }, []);

  const cargadoRef = useRef(false);
  const cargandoRef = useRef(false);
  const cargarDatosRef = useRef(null);
  const hojaActualRef = useRef('');
  const turnosRef = useRef({});
  const turnosBackupRef = useRef({});
  const personalRef = useRef([]);
  const totalDiasMesRef = useRef(0);
  const todoElPersonalRef = useRef([]);
  const toastTimeoutRef = useRef(null);
  const mostrarToastRef = useRef(null);
  const cargarHojasRef = useRef(false);

  // ============================================
  // ESTADO
  // ============================================
  const [config, setConfig] = useState(DEFAULT_GOOGLE_CONFIG);
  const [hojasDisponibles, setHojasDisponibles] = useState([]);
  const [personal, setPersonal] = useState([]);
  const [todoElPersonal, setTodoElPersonal] = useState([]);
  const [turnos, setTurnos] = useState({});
  // Texto crudo de cada celda (para verificar solicitudes de cambio).
  const [turnosTexto, setTurnosTexto] = useState({});
  const [turnosBackup, setTurnosBackup] = useState({});
  const [turnoActivo, setTurnoActivo] = useState('M');
  const [rolHabilitado, setRolHabilitado] = useState(() => {
    if (esAdmin) return true;
    // El visualizador siempre entra en modo lectura.
    if (esVisualizador) return false;
    try {
      const key = `${STORAGE_ESTADOS}_${hojaDelMesActual()}`;
      const g = localStorage.getItem(key);
      if (g) { const e = JSON.parse(g); if (e[areaAsignada] === true) return false; }
    } catch { void 0; }
    return true;
  });
  const [cargando, setCargando] = useState(true);
  const [appsScriptError, setAppsScriptError] = useState('');
  const [errorCarga, setErrorCarga] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [semanaActual, setSemanaActual] = useState(() => semanaInicial(new Date().getMonth() + 1, new Date().getFullYear()));
  const [toast, setToast] = useState(null);
  // Estado de la cola de guardado: {pendientes, enviando, error, ultimoOk}
  const [estadoGuardado, setEstadoGuardado] = useState(colaGuardado.estado);
  const [menuAbierto, setMenuAbierto] = useState(false);
  // Admin: area a mostrar ('TODAS' o una area). Se recuerda en la sesion.
  const [filtroArea, setFiltroArea] = useState(() => {
    try { return sessionStorage.getItem(STORAGE_FILTRO_AREA) || 'TODAS'; } catch { return 'TODAS'; }
  });
  useEffect(() => {
    try { sessionStorage.setItem(STORAGE_FILTRO_AREA, filtroArea); } catch { /* noop */ }
  }, [filtroArea]);
  useEffect(() => colaGuardado.suscribir(setEstadoGuardado), []);

  // ============================================
  // NAVEGACIÓN MES/AÑO
  // ============================================
  const mesActualNum = new Date().getMonth() + 1;
  const anioActualNum = new Date().getFullYear();
  const [mesNavegacion, setMesNavegacion] = useState(mesActualNum);
  // Vista separada: 'area' vs 'propia' (solo mi horario).
  const [vistaPropia, setVistaPropia] = useState(false);
  const [anioNavegacion, setAnioNavegacion] = useState(anioActualNum);

  // ============================================
  // CELDAS MODIFICADAS
  // ============================================
  const [celdasModificadas, setCeldasModificadas] = useState(() => {
    try {
      const key = `ocr_celdas_modificadas_${hojaDelMesActual()}`;
      const raw = localStorage.getItem(key);
      if (raw) {
        const arr = JSON.parse(raw);
        return new Map(arr);
      }
    } catch { void 0; }
    return new Map();
  });

  // ============================================
  // MODALES
  // ============================================
  const [modalCambioAbierto, setModalCambioAbierto] = useState(false);
  const [trabajadorSeleccionado, setTrabajadorSeleccionado] = useState(null);
  const [modalSolicitudAbierto, setModalSolicitudAbierto] = useState(false);
  // 'lista' = bandeja/mis solicitudes; 'registro' = formulario de nuevo cambio.
  const [vistaInicialSolicitud, setVistaInicialSolicitud] = useState('lista');
  const [modalDescansoAbierto, setModalDescansoAbierto] = useState(false);
  const [modalHistorialAbierto, setModalHistorialAbierto] = useState(false);
  const [historialCambios, setHistorialCambios] = useState([]);
  const [mostrarPanelAdmin, setMostrarPanelAdmin] = useState(false);
  const [seleccionados, setSeleccionados] = useState(new Set());
  const [diasSeleccionadosSemana, setDiasSeleccionadosSemana] = useState([1, 2, 3, 4, 5]);
  const [modoPatron, setModoPatron] = useState(false);
  const [patronRotativo, setPatronRotativo] = useState(['M', 'T', 'N']);
  const [mostrarModalFrancos, setMostrarModalFrancos] = useState(false);
  const [francosDescartados, setFrancosDescartados] = useState(() => {
    try {
      const key = `ocr_francos_descartados_${mesActualNum}_${anioActualNum}`;
      return sessionStorage.getItem(key) === 'true';
    } catch { return false; }
  });
  const [mostrarImpresion, setMostrarImpresion] = useState(false);
  const [mostrarCambiarPassword, setMostrarCambiarPassword] = useState(false);
  const [mostrarAdminUsuarios, setMostrarAdminUsuarios] = useState(false);

  // ============================================
  // MES/AÑO DERIVADOS
  // ============================================
  const mesSeleccionado = mesNavegacion;
  const anioSeleccionado = anioNavegacion;
  // "NOVIEMBRE" (2026) o "ENERO 2027": la pestana depende del mes Y del anio.
  const hojaSeleccionada = useMemo(() => nombreHoja(mesSeleccionado, anioSeleccionado) || hojaDelMesActual(), [mesSeleccionado, anioSeleccionado]);
  const totalDiasMes = useMemo(() => new Date(anioSeleccionado, mesSeleccionado, 0).getDate(), [mesSeleccionado, anioSeleccionado]);
  // Navegacion: solo anios y meses que tienen pestana en el libro.
  const aniosNavMovil = hojasDisponibles.length ? aniosDeHojas(hojasDisponibles) : ANIOS;
  const mesesNavMovil = hojasDisponibles.length ? mesesDeAnio(hojasDisponibles, anioSeleccionado) : MESES.map((_, i) => i + 1);

  // ============================================
  // REFERENCIAS ACTUALIZADAS
  // ============================================
  useEffect(() => {
    hojaActualRef.current = hojaSeleccionada;
  }, [hojaSeleccionada]);

  useEffect(() => {
    turnosRef.current = turnos;
  }, [turnos]);

  useEffect(() => {
    turnosBackupRef.current = turnosBackup;
  }, [turnosBackup]);

  useEffect(() => {
    personalRef.current = personal;
  }, [personal]);

  useEffect(() => {
    totalDiasMesRef.current = totalDiasMes;
  }, [totalDiasMes]);

  useEffect(() => {
    todoElPersonalRef.current = todoElPersonal;
  }, [todoElPersonal]);

  // ============================================
  // PERSISTIR CELDAS MODIFICADAS
  // ============================================
  useEffect(() => {
    try {
      const key = `ocr_celdas_modificadas_${hojaSeleccionada}`;
      if (celdasModificadas.size > 0) {
        localStorage.setItem(key, JSON.stringify([...celdasModificadas]));
      } else {
        localStorage.removeItem(key);
      }
    } catch { void 0; }
  }, [celdasModificadas, hojaSeleccionada]);

  // ============================================
  // NAVEGACIÓN MES/AÑO — HANDLERS
  // ============================================
  const resetNavegacion = useCallback((nuevoMes, nuevoAnio) => {
    setMesNavegacion(nuevoMes);
    setAnioNavegacion(nuevoAnio);
    setSemanaActual(semanaInicial(nuevoMes, nuevoAnio));
    setPersonal([]);
    setTodoElPersonal([]);
    setTurnos({}); setTurnosTexto({});
    setTurnosBackup({});
    setCeldasModificadas(new Map());
    setFrancosDescartados(false);
    setSeleccionados(new Set());
    turnosRef.current = {};
    turnosBackupRef.current = {};
    guardarSesion(nuevoMes, nuevoAnio);
    cargadoRef.current = false;
    cargandoRef.current = false;
  }, [mesNavegacion, anioNavegacion]);

  const handleMesChangeUsuario = useCallback((nuevoMes) => {
    if (nuevoMes === mesNavegacion) return;
    resetNavegacion(nuevoMes, anioNavegacion);
  }, [mesNavegacion, anioNavegacion, resetNavegacion]);

  const handleAnioChangeUsuario = useCallback((nuevoAnio) => {
    if (nuevoAnio === anioNavegacion) return;
    // Mismo mes en el otro anio si existe; si no, el primer mes disponible.
    const h = hojasDisponibles.length ? hojaParaAnio(hojasDisponibles, nuevoAnio, mesNavegacion) : null;
    const p = h ? parseHoja(h) : { mes: mesActualNum, anio: nuevoAnio };
    resetNavegacion(p.mes, p.anio);
  }, [anioNavegacion, mesNavegacion, mesActualNum, resetNavegacion, hojasDisponibles]);

  const navigateMonth = useCallback((direction) => {
    // Salta a la pestana anterior/siguiente que exista (dic 2026 -> ene 2027).
    if (hojasDisponibles.length) {
      const h = hojaVecina(hojasDisponibles, nombreHoja(mesNavegacion, anioNavegacion), direction);
      if (!h) return;
      const p = parseHoja(h);
      resetNavegacion(p.mes, p.anio);
      return;
    }
    let nuevoMes = mesNavegacion + direction;
    let nuevoAnio = anioNavegacion;
    if (nuevoMes < 1) { nuevoMes = 12; nuevoAnio--; }
    if (nuevoMes > 12) { nuevoMes = 1; nuevoAnio++; }
    if (nuevoMes === mesNavegacion && nuevoAnio === anioNavegacion) return;
    resetNavegacion(nuevoMes, nuevoAnio);
  }, [mesNavegacion, anioNavegacion, resetNavegacion, hojasDisponibles]);

  // ============================================
  // CARGA DE HOJAS
  // ============================================
  const cargarHojas = useCallback(async () => {
    try {
      const h = await getSheetMetadata();
      const hMeses = soloHojasMes(h);
      setHojasDisponibles(hMeses);

      // Apps Script health check eliminado — el backend maneja las escrituras
      setAppsScriptError('');

      const hojaElegida = hojaInicialParaArea(areaAsignada, hMeses);
      setConfig(prev => {
        if (prev.sheetName === hojaElegida) return prev;
        return { ...prev, sheetName: hojaElegida };
      });
    } catch (e) { console.error('Error al cargar hojas:', e); }
  }, [areaAsignada]);

  useEffect(() => { 
    if (cargarHojasRef.current) return;
    cargarHojasRef.current = true;
    cargarHojas(); 
  }, [cargarHojas]);

  // ============================================
  // ACTUALIZAR ESTADO AREA
  // ============================================
  const actualizarEstadoArea = useCallback((area, bloqueado) => {
    try {
      const key = `${STORAGE_ESTADOS}_${hojaSeleccionada}`;
      const g = localStorage.getItem(key);
      const e = g ? JSON.parse(g) : {};
      e[area] = bloqueado;
      localStorage.setItem(key, JSON.stringify(e));
    } catch { void 0; }
  }, [hojaSeleccionada]);

  // ============================================
  // VERIFICAR AREA FINALIZADA
  // ============================================
  const verificarAreaFinalizadaEnSheets = useCallback(async () => {
    if (esAdmin) return false;
    try { 
      const rows = await readSheet('ESTADOS', 'A:C');
      for (const fila of rows) { 
        if (fila[0] === hojaSeleccionada && fila[1] === areaAsignada && fila[2] === 'FINALIZADO') return true; 
      } 
      return false; 
    } catch { 
      return false; 
    }
  }, [areaAsignada, esAdmin, hojaSeleccionada]);

  // ============================================
  // CARGA DE DATOS - CORREGIDA
  // ============================================
  const cargarDatos = useCallback(async () => {
    if (!config.sheetId || !hojaSeleccionada) return;
    if (cargadoRef.current || cargandoRef.current) {
      console.log('⏳ Carga ya completada o en progreso, omitiendo');
      return;
    }
    
    cargandoRef.current = true;
    setCargando(true); 
    setErrorCarga(null);
    
    try {
      const rows = await readSheet(hojaSeleccionada, 'A:AJ');
      
      if (rows.length < 2) { 
        setPersonal([]); 
        setTodoElPersonal([]);
        setTurnos({}); setTurnosTexto({}); 
        setTurnosBackup({}); 
        cargadoRef.current = true;
        cargandoRef.current = false;
        setCargando(false);
        return; 
      }
      
      const todos = [], filtrados = [], tObj = {}, txObj = {};
      
      for (let i = 1; i < rows.length; i++) {
        const cols = rows[i]; 
        if (!cols || cols.length < 3) continue;
        const af = (cols[3] || '').trim();
        const emp = { id: i, fila: i + 1, dni: (cols[0]||'').trim(), grado: (cols[1]||'').trim(), nombre: (cols[2]||'').trim(), area: af };
        todos.push(emp);
        
        // FILTRO POR ROL
        let incluir = false;
        if (esAdmin) {
          incluir = true;
        } else if (esVisualizador) {
          // Lector: sus areas asignadas; sin areas asignadas ve todo.
          // Su propia fila siempre se incluye aunque trabaje en otra area.
          const asignadas = (user?.areas || [])
            .filter(Boolean)
            .map(a => a.trim().toUpperCase());
          incluir = (asignadas.length === 0
            ? true
            : asignadas.includes((af || '').trim().toUpperCase()) || af === 'SIN_SERVICIO')
            || esFilaPropia(emp, user);
        } else if (esJefe) {
          incluir = af === areaAsignada || af === 'SIN_SERVICIO' || esFilaPropia(emp, user);
        } else if (esUsuario && user) {
          const nombreUser = (user.nombre || '').toLowerCase().trim();
          const nombreEmp = (emp.nombre || '').toLowerCase().trim();
          incluir = nombreEmp === nombreUser;
        } else {
          incluir = af === areaAsignada || af === 'SIN_SERVICIO';
        }
        
        if (incluir) {
          filtrados.push(emp);
        }
        
        const te = {}, tx = {};
        for (let d = 0; d < totalDiasMes; d++) {
          const val = (cols[5+d]||'').trim();
          tx[d+1] = val;
          te[d+1] = valorACodigo(val);
        }
        tObj[i] = te; txObj[i] = tx;
      }

      // Cambios de este dispositivo que aun no confirmo el servidor (p.ej. se
      // recargo la pagina sin conexion): se muestran con su valor pendiente.
      for (const p of colaGuardado.pendientesDeHoja(hojaSeleccionada)) {
        const id = p.fila - 1;
        if (tObj[id]) tObj[id] = { ...tObj[id], [p.dia]: valorACodigo(p.valor) };
      }
      
      // Verificar si el área está bloqueada
      const bloqueadoPorBoton = await verificarAreaFinalizadaEnSheets();
      if (esAdmin) { setRolHabilitado(true); }
      else if (esVisualizador) { setRolHabilitado(false); }
      else { setRolHabilitado(!bloqueadoPorBoton); actualizarEstadoArea(areaAsignada, bloqueadoPorBoton); }
      
      setPersonal(ordenarPersonalPorGrado(filtrados));
      setTodoElPersonal(todos);
      setTurnos(tObj); setTurnosTexto(txObj);
      setTurnosBackup(JSON.parse(JSON.stringify(tObj))); 
      
      // Cargar celdas modificadas via backend proxy
      try {
        const rowsMod = await readSheet('CELDA_MODIFICADA', 'A:H');
        const mapaMod = new Map();
        for (let m = 1; m < rowsMod.length; m++) {
          const row = rowsMod[m];
          if (String(row[0] || '') !== hojaSeleccionada) continue;
          const fila = parseInt(row[1]);
            const dia = parseInt(row[2]);
            if (!fila || !dia) continue;
            const empIdForMap = fila - 1;
            mapaMod.set(`${empIdForMap}-${dia}`, {
              valorAnterior: String(row[3] || ''),
              valorNuevo: String(row[4] || ''),
              responsable: String(row[5] || ''),
              fecha: row[6] || '',
              tipo: String(row[7] || 'directo')
            });
          }
          // Siempre actualizar el mapa (aunque esté vacío) para limpiar datos del mes anterior
          setCeldasModificadas(mapaMod);
      } catch (e) { console.error('Error cargando CELDA_MODIFICADA:', e); }
      
      cargadoRef.current = true;
      
    } catch (e) { 
      console.error('Error al cargar datos:', e); 
      setErrorCarga(e.message);
    }
    finally { 
      cargandoRef.current = false; 
      setCargando(false); 
    }
  }, [config.sheetId, config.apiKey, hojaSeleccionada, totalDiasMes, areaAsignada, esAdmin, esVisualizador, verificarAreaFinalizadaEnSheets, actualizarEstadoArea, esJefe, esUsuario, user]);

  // Guardar referencia a cargarDatos
  useEffect(() => {
    cargarDatosRef.current = cargarDatos;
  }, [cargarDatos]);

  // ============================================
  // CARGA INICIAL
  // ============================================
  useEffect(() => {
    if (hojaSeleccionada && config.sheetId && !cargadoRef.current && !cargandoRef.current) {
      console.log('🚀 Carga inicial MobileRolView');
      cargarDatosRef.current?.();
    }
  }, [hojaSeleccionada, config.sheetId]);

  // ============================================
  // RECARGA CUANDO CAMBIA EL MES/AÑO
  // ============================================
  useEffect(() => {
    if (cargadoRef.current && !cargandoRef.current) {
      cargadoRef.current = false;
      cargarDatosRef.current?.();
    }
  }, [mesNavegacion, anioNavegacion]);

  // ============================================
  // EVENTO DESBLOQUEO
  // ============================================
  useEffect(() => {
    const handleDesbloqueo = (e) => {
      if (!esVisualizador && e.detail.area === areaAsignada) { 
        setRolHabilitado(true);
        cargadoRef.current = false;
        cargarDatos();
      }
    };
    window.addEventListener('area-desbloqueada', handleDesbloqueo);
    return () => window.removeEventListener('area-desbloqueada', handleDesbloqueo);
  }, [areaAsignada, cargarDatos, esVisualizador]);

  // ============================================
  // SOLICITUD APROBADA
  // ============================================
  useEffect(() => {
    let timer = null;
    const handleSolicitudAprobada = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { 
        if (!guardando && !modalCambioAbierto) {
          cargadoRef.current = false;
          cargarDatos();
        }
      }, 1500);
    };
    window.addEventListener('solicitud-aprobada', handleSolicitudAprobada);
    return () => { 
      window.removeEventListener('solicitud-aprobada', handleSolicitudAprobada); 
      if (timer) clearTimeout(timer); 
    };
  }, [cargarDatos, guardando, modalCambioAbierto]);

  // ============================================
  // GUARDADO: COLA + TIEMPO REAL
  // ============================================
  // Cada celda editada va a `colaGuardado`: se envia por lotes, en orden, con
  // reintento y persistencia local hasta que el servidor confirma. No hay
  // "guardado diferido" ni autoguardado por intervalo: cada toque ya esta en
  // camino al servidor.
  const dniDeFila = useCallback((fila) => {
    const emp = todoElPersonalRef.current.find(p => p.fila === fila)
      || personalRef.current.find(p => p.fila === fila);
    return emp?.dni || '';
  }, []);

  /** Varias celdas a la vez (aplicar a seleccion, patron, borrar): un solo lote. */
  const guardarCeldasLote = useCallback((celdas) => {
    if (!hojaSeleccionada || !celdas.length) return;
    colaGuardado.encolar(celdas.map(c => ({
      hoja: hojaSeleccionada, fila: c.fila, dia: c.dia, valor: codigoATexto(c.valor), dni: dniDeFila(c.fila),
    })));
  }, [hojaSeleccionada, dniDeFila]);

  // Si el servidor rechaza definitivamente un cambio, avisar y volver a leer
  // la hoja para que la pantalla muestre lo que realmente quedo guardado.
  useEffect(() => colaGuardado.alFallar((celdas, motivo) => {
    const deEstaHoja = celdas.filter(c => c.hoja === hojaActualRef.current);
    if (!deEstaHoja.length) return;
    mostrarToastRef.current?.(`${deEstaHoja.length} cambio(s) NO se guardaron: ${motivo}`, 'error');
    cargadoRef.current = false;
    cargarDatosRef.current?.();
  }), []);

  // ------------------------------------------------------------
  // Tiempo real: aplicar lo que cambiaron otros usuarios
  // ------------------------------------------------------------
  const aplicarCambiosRemotos = useCallback(async () => {
    const hoja = hojaActualRef.current;
    if (!hoja || !cargadoRef.current || cargandoRef.current) return;
    const inicioLectura = Date.now();
    const rows = await readSheet(hoja, 'A:AJ');
    if (hoja !== hojaActualRef.current || cargandoRef.current || !cargadoRef.current) return;

    // Cambio de estructura (altas, bajas, filas movidas): recarga completa.
    const todos = todoElPersonalRef.current;
    const filasValidas = rows.slice(1).filter(c => c && c.length >= 3).length;
    const estructuraCambio = filasValidas !== todos.length || todos.some(emp => {
      const c = rows[emp.id] || [];
      return (c[0] || '').trim() !== emp.dni || (c[2] || '').trim() !== emp.nombre
        || (c[3] || '').trim() !== emp.area;
    });
    if (estructuraCambio) {
      cargadoRef.current = false;
      cargarDatosRef.current?.();
      return;
    }

    const dias = totalDiasMesRef.current;
    const actual = turnosRef.current;
    let nuevos = null, nuevosTexto = null;
    for (const emp of todos) {
      const c = rows[emp.id] || [];
      for (let d = 1; d <= dias; d++) {
        const texto = String(c[4 + d] || '').trim();
        const remoto = valorACodigo(texto);
        if ((actual[emp.id]?.[d] || '') === remoto) continue;
        // Lo que este dispositivo edito y aun no se confirmo (o se confirmo
        // despues de iniciar esta lectura) manda sobre la lectura remota.
        if (colaGuardado.protegida(hoja, emp.fila, d, inicioLectura)) continue;
        if (!nuevos) { nuevos = { ...actual }; nuevosTexto = {}; }
        nuevos[emp.id] = { ...nuevos[emp.id], [d]: remoto };
        nuevosTexto[emp.id] = { ...(nuevosTexto[emp.id] || {}), [d]: texto };
      }
    }
    if (nuevos) {
      turnosRef.current = nuevos;
      setTurnos(nuevos);
      setTurnosBackup(nuevos);
      setTurnosTexto(prev => {
        const n = { ...prev };
        for (const [id, tx] of Object.entries(nuevosTexto)) n[id] = { ...(n[id] || {}), ...tx };
        return n;
      });
    }

    // Marcas de celdas modificadas (punto verde).
    try {
      const rowsMod = await readSheet('CELDA_MODIFICADA', 'A:H');
      if (hoja !== hojaActualRef.current) return;
      const mapa = new Map();
      for (let m = 1; m < rowsMod.length; m++) {
        const row = rowsMod[m];
        if (String(row[0] || '') !== hoja) continue;
        const fila = parseInt(row[1]), dia = parseInt(row[2]);
        if (!fila || !dia) continue;
        mapa.set(`${fila - 1}-${dia}`, {
          valorAnterior: String(row[3] || ''), valorNuevo: String(row[4] || ''),
          responsable: String(row[5] || ''), fecha: row[6] || '', tipo: String(row[7] || 'directo')
        });
      }
      setCeldasModificadas(mapa);
    } catch { /* marcas opcionales */ }
  }, []);

  useEffect(() => {
    if (!hojaSeleccionada) return undefined;
    return escucharCambios(hojaSeleccionada, aplicarCambiosRemotos);
  }, [hojaSeleccionada, aplicarCambiosRemotos]);

  // ============================================
  // CÁLCULOS
  // ============================================
  const fechaBase = useMemo(() => new Date(anioSeleccionado, mesSeleccionado - 1, 1), [anioSeleccionado, mesSeleccionado]);
  
  const totalSemanas = useMemo(() => {
    const ultimoDia = new Date(anioSeleccionado, mesSeleccionado, 0);
    const primerDiaSemana = new Date(anioSeleccionado, mesSeleccionado - 1, 1).getDay();
    return Math.ceil((ultimoDia.getDate() + primerDiaSemana) / 7);
  }, [anioSeleccionado, mesSeleccionado]);
  
  const slotsSemana = useMemo(() => getSlotsSemana(fechaBase, semanaActual), [fechaBase, semanaActual]);
  const diasSemana = useMemo(() => slotsSemana.filter(Boolean), [slotsSemana]);
  const diasAfectados = useMemo(() => diasSemana.filter(d => diasSeleccionadosSemana.includes(d.diaSemana)).map(d => d.dia), [diasSemana, diasSeleccionadosSemana]);

  const personalFiltrado = useMemo(() => {
    let r = personal;
    // Admin: ve todo el personal; el filtro por area evita una lista enorme.
    if (esAdmin && filtroArea && filtroArea !== 'TODAS') {
      const fa = filtroArea.trim().toUpperCase();
      r = r.filter(p => String(p.area || '').trim().toUpperCase() === fa);
    }
    if (vistaPropia) {
      r = r.filter(p => esFilaPropia(p, user));
    } else if (esVisualizador || esJefe) {
      // En la vista del area no se mezcla la fila propia si es de otra area.
      const asignadas = (user?.areas || []).filter(Boolean).map(a => a.trim().toUpperCase());
      const areaGestionada = String(areaAsignada || '').trim().toUpperCase();
      r = r.filter(p => !esFilaPropia(p, user)
        || (asignadas.length
          ? asignadas.includes(String(p.area || '').trim().toUpperCase())
          : String(p.area || '').trim().toUpperCase() === areaGestionada));
    }
    if (busqueda.trim()) {
      const term = busqueda.toLowerCase();
      r = r.filter(p => (p.nombre || '').toLowerCase().includes(term) || (p.grado || '').toLowerCase().includes(term) || (p.dni || '').includes(term));
    }
    return ordenarPersonalPorGrado(r);
  }, [personal, busqueda, vistaPropia, esVisualizador, esJefe, user, areaAsignada, esAdmin, filtroArea]);

  // Lista por tramos: con cientos de personas el primer dibujado es liviano.
  const [limiteVisible, setLimiteVisible] = useState(40);
  useEffect(() => { setLimiteVisible(40); }, [filtroArea, busqueda, vistaPropia, hojaSeleccionada]);

  // Areas presentes en la hoja (para el filtro del admin), con su cantidad.
  const areasConConteo = useMemo(() => {
    const m = new Map();
    personal.forEach(p => {
      const a = String(p.area || '').trim();
      if (a) m.set(a, (m.get(a) || 0) + 1);
    });
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [personal]);

  // Si el area filtrada ya no existe en este mes, volver a "todas".
  useEffect(() => {
    if (filtroArea !== 'TODAS' && personal.length && !areasConConteo.some(([a]) => a === filtroArea)) {
      setFiltroArea('TODAS');
    }
  }, [areasConConteo, filtroArea, personal.length]);

  // Deslizar el dedo a izquierda/derecha cambia de semana.
  const toqueRef = useRef(null);
  const onTouchStartLista = useCallback((e) => {
    const t = e.touches?.[0];
    toqueRef.current = t ? { x: t.clientX, y: t.clientY, ts: Date.now() } : null;
  }, []);
  const onTouchEndLista = useCallback((e) => {
    const ini = toqueRef.current; toqueRef.current = null;
    const t = e.changedTouches?.[0];
    if (!ini || !t) return;
    const dx = t.clientX - ini.x, dy = t.clientY - ini.y;
    if (Math.abs(dx) < 70 || Math.abs(dy) > 45 || Date.now() - ini.ts > 600) return;
    setSemanaActual(s => {
      const max = Math.ceil((new Date(anioNavegacion, mesNavegacion, 0).getDate() + new Date(anioNavegacion, mesNavegacion - 1, 1).getDay()) / 7) - 1;
      return dx < 0 ? Math.min(max, s + 1) : Math.max(0, s - 1);
    });
  }, [anioNavegacion, mesNavegacion]);

  // Usar hook compartido para francos invalidos
  const francosInvalidos = useFrancosInvalidos(personal, turnos, totalDiasMes, esPersonalCivil);
  const { totalFrancosInvalidos, totalInfraccionesFrancos, idsConFrancosInvalidos } = useFrancosStats(francosInvalidos);
  const todosLosTurnos = useMemo(() => Object.keys(TURNO_MAP), []);

  // ============================================
  // TOAST
  // ============================================
  const mostrarToast = useCallback((mensaje, tipo = 'info') => {
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    setToast({ mensaje, tipo });
    toastTimeoutRef.current = setTimeout(() => setToast(null), tipo === 'error' ? 7000 : 2500);
  }, []);
  mostrarToastRef.current = mostrarToast;

  const descartarFrancos = useCallback(() => {
    setFrancosDescartados(true);
    try { sessionStorage.setItem(`ocr_francos_descartados_${mesNavegacion}_${anioNavegacion}`, 'true'); } catch { /* ignore */ }
  }, [mesNavegacion, anioNavegacion]);

  // ============================================
  // MANEJADORES DE CELDAS
  // ============================================
  /**
   * Aplica cambios en pantalla (al instante) y los encola para guardar.
   * Usa turnosRef (no el `turnos` del render) para que toques muy rapidos
   * sobre la misma celda partan siempre del valor mas reciente.
   * @param {Array<{empId:number, dia:number, codigo:string}>} cambios
   */
  const aplicarCeldas = useCallback((cambios) => {
    const base = turnosRef.current || {};
    const n = { ...base };
    const aGuardar = [];
    for (const c of cambios) {
      if ((n[c.empId]?.[c.dia] || '') === (c.codigo || '')) continue;
      n[c.empId] = { ...(n[c.empId] || {}), [c.dia]: c.codigo || '' };
      const emp = personalRef.current.find(p => p.id === c.empId);
      if (emp) aGuardar.push({ fila: emp.fila, dia: c.dia, valor: c.codigo || '' });
    }
    if (!aGuardar.length) return 0;
    turnosRef.current = n;
    setTurnos(n);
    guardarCeldasLote(aGuardar);
    return aGuardar.length;
  }, [guardarCeldasLote]);

  const handleDiaClick = useCallback((empId, fechaStr) => {
    if (!rolHabilitado) { mostrarToast('Rol cerrado: solo lectura', 'warning'); return; }
    const dia = parseInt(fechaStr.split('-')[2]);
    const actual = turnosRef.current[empId]?.[dia] || '';
    // Tocar con el mismo turno lo quita; con otro, lo reemplaza.
    aplicarCeldas([{ empId, dia, codigo: actual === turnoActivo ? '' : turnoActivo }]);
  }, [rolHabilitado, turnoActivo, aplicarCeldas, mostrarToast]);

  const handleKeyDownCelda = useCallback((e, empId, dia) => {
    if (!rolHabilitado) return;
    const letra = e.key.toUpperCase();
    if (TURNO_MAP[letra]) {
      e.preventDefault(); e.stopPropagation();
      aplicarCeldas([{ empId, dia, codigo: letra }]);
      const idx = diasSemana.findIndex(d => d.dia === dia);
      if (idx >= 0 && idx < diasSemana.length - 1) {
        setTimeout(() => {
          const nc = document.querySelector(`[data-celda="${empId}-${diasSemana[idx + 1].dia}"]`);
          if (nc) nc.focus();
        }, 30);
      }
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault(); e.stopPropagation();
      aplicarCeldas([{ empId, dia, codigo: '' }]);
    }
  }, [rolHabilitado, diasSemana, aplicarCeldas]);

  // ============================================
  // SELECCIÓN MÚLTIPLE
  // ============================================
  const toggleSeleccion = useCallback((empId) => { 
    if (!rolHabilitado && !esAdmin) return; 
    setSeleccionados(prev => { 
      const n = new Set(prev); 
      n.has(empId) ? n.delete(empId) : n.add(empId); 
      return n; 
    }); 
  }, [rolHabilitado, esAdmin]);

  const seleccionarTodos = useCallback(() => { 
    if (!rolHabilitado && !esAdmin) return; 
    setSeleccionados(new Set(personalFiltrado.map(e => e.id))); 
  }, [rolHabilitado, esAdmin, personalFiltrado]);

  const limpiarSeleccion = useCallback(() => setSeleccionados(new Set()), []);
  const toggleDiaSemana = useCallback((di) => { 
    if (!rolHabilitado && !esAdmin) return; 
    setDiasSeleccionadosSemana(prev => prev.includes(di) ? prev.filter(d => d !== di) : [...prev, di]); 
  }, [rolHabilitado, esAdmin]);

  const seleccionarGrupo = useCallback((g) => { 
    if (!rolHabilitado && !esAdmin) return; 
    setDiasSeleccionadosSemana(g.dias); 
  }, [rolHabilitado, esAdmin]);

  const aplicarTurnoSeleccion = useCallback(() => {
    if (!rolHabilitado) return;
    if (seleccionados.size === 0) { mostrarToast('Seleccione al menos un trabajador', 'warning'); return; }
    if (diasAfectados.length === 0) { mostrarToast('Seleccione al menos un dia', 'warning'); return; }
    const cambios = [];
    seleccionados.forEach(empId => diasAfectados.forEach(dia => cambios.push({ empId, dia, codigo: turnoActivo })));
    aplicarCeldas(cambios);
    mostrarToast(`${TURNO_MAP[turnoActivo]?.nombre || turnoActivo} aplicado a ${seleccionados.size} personal (${diasAfectados.length} dias)`, 'success');
  }, [rolHabilitado, seleccionados, diasAfectados, turnoActivo, aplicarCeldas, mostrarToast]);

  const aplicarPatronRotativo = useCallback(() => {
    if (!rolHabilitado) return;
    if (seleccionados.size === 0) { mostrarToast('Seleccione al menos un trabajador', 'warning'); return; }
    if (diasAfectados.length === 0) { mostrarToast('Seleccione al menos un dia', 'warning'); return; }
    const patron = patronRotativo.length ? patronRotativo : ['M'];
    const cambios = [];
    seleccionados.forEach(empId => diasAfectados.forEach((dia, idx) => cambios.push({ empId, dia, codigo: patron[idx % patron.length] })));
    aplicarCeldas(cambios);
    mostrarToast(`Patron rotativo aplicado a ${seleccionados.size} personal`, 'success');
    setModoPatron(false);
  }, [rolHabilitado, seleccionados, diasAfectados, patronRotativo, aplicarCeldas, mostrarToast]);

  const limpiarTurnosSeleccionados = useCallback(() => {
    if (!rolHabilitado || seleccionados.size === 0) return;
    if (!window.confirm(`Borrar TODOS los turnos de ${seleccionados.size} personal en el mes?`)) return;
    const cambios = [];
    seleccionados.forEach(empId => {
      for (let dia = 1; dia <= totalDiasMes; dia++) cambios.push({ empId, dia, codigo: '' });
    });
    aplicarCeldas(cambios);
    mostrarToast(`Turnos borrados de ${seleccionados.size} personal`, 'success');
    limpiarSeleccion();
  }, [rolHabilitado, seleccionados, totalDiasMes, aplicarCeldas, mostrarToast, limpiarSeleccion]);

  const handleAbrirModalCambio = useCallback((emp) => { setTrabajadorSeleccionado(emp); setModalCambioAbierto(true); }, []);

  // ============================================
  // REGISTRAR CAMBIO DE TURNO (async para evitar lock contention con guardarCelda)
  // ============================================
  const registrarCambioTurno = useCallback(async (empId, cambios) => {
    // 1. Actualizar estado local inmediatamente
    // (copias nuevas: antes se mutaba el objeto previo del estado)
    const conCambios = (prev) => {
      const fila = { ...(prev[empId] || {}) };
      cambios.forEach(c => { fila[c.dia] = c.turnoNuevoCodigo || ''; });
      return { ...prev, [empId]: fila };
    };
    turnosRef.current = conCambios(turnosRef.current || {});
    setTurnos(turnosRef.current);
    setTurnosBackup(conCambios);
    setCeldasModificadas(prev => {
      const next = new Map(prev);
      cambios.forEach(c => next.set(`${empId}-${c.dia}`, { turnoAnterior: c.turnoAnterior || '', turnoNuevo: c.turnoNuevoCodigo || '', tipo: 'solicitud' }));
      return next;
    });
    // 2. Persistir en CELDA_MODIFICADA (esperar cada fetch para liberar el lock antes de guardarCelda)
    if (config.appsScriptUrl) {
      const emp = personal.find(p => p.id === empId);
      const filaEnvio = emp ? emp.fila : 0;
      for (const c of cambios) {
        try {
          await postToAppsScript(config.appsScriptUrl, {
            accion: 'registrarCeldaModificada',
            hoja: hojaSeleccionada,
            fila: filaEnvio,
            dia: c.dia,
            valorAnterior: c.turnoAnterior || '',
            valorNuevo: c.turnoNuevoCodigo || '',
            responsable: responsable || 'ADMIN',
            tipo: 'solicitud'
          });
        } catch { /* no-cors errors are expected */ }
      }
    }
    mostrarToast(`${cambios.length} cambio(s) registrado(s)`, 'success');
  }, [mostrarToast, config.appsScriptUrl, hojaSeleccionada, personal, responsable]);

  // ============================================
  // GUARDAR DESCANSO MEDICO
  // ============================================
  // El backend marca el rol (todos los meses afectados, ubicando a la persona
  // por DNI/nombre) y deja constancia. Devuelve el resultado al modal.
  const guardarDescansoMedico = useCallback(async (descanso) => {
    const r = await descansosService.registrarEnRol(descanso);
    if (!r.success) return r;
    const visible = (r.hojas || []).find(h => h.hoja === hojaSeleccionada);
    const emp = visible && personal.find(p => String(p.id) === String(descanso.personal_id));
    if (visible && emp) {
      const marcar = (prev) => {
        const fila = { ...(prev[emp.id] || {}) };
        visible.dias.forEach(dia => { fila[dia] = 'DM'; });
        return { ...prev, [emp.id]: fila };
      };
      // Un toque pendiente en esos dias no debe pisar el descanso ya guardado.
      visible.dias.forEach(dia => colaGuardado.descartar(hojaSeleccionada, emp.fila, dia));
      turnosRef.current = marcar(turnosRef.current || {});
      setTurnos(turnosRef.current);
      setTurnosBackup(marcar); // ya esta guardado en la hoja
    }
    return r;
  }, [personal, hojaSeleccionada]);

  // ============================================
  // LIMPIAR CELDAS MODIFICADAS
  // ============================================
  const limpiarCeldasModificadasPersistidas = useCallback(() => {
    if (!config.appsScriptUrl || !hojaSeleccionada) return;
    postToAppsScript(config.appsScriptUrl, {
      accion: 'limpiarCeldasModificadas', hoja: hojaSeleccionada
    }).catch(() => {});
  }, [config.appsScriptUrl, hojaSeleccionada]);

  // ============================================
  // GUARDAR CELDA CON REGISTRO
  // ============================================
  const guardarCeldaConRegistro = useCallback(async (fila, dia, valor) => {
    if (!config.appsScriptUrl || !hojaSeleccionada) throw new Error('Configuracion incompleta');
    // Este guardado (con historial) manda: un toque pendiente de la misma
    // celda no debe llegar despues y pisarlo.
    colaGuardado.descartar(hojaSeleccionada, fila, dia);
    // Los errores se propagan al modal (antes se ocultaban).
      await postToAppsScript(config.appsScriptUrl, {
        accion: 'guardarCelda',
        hoja: hojaSeleccionada,
        fila,
        columna: columnaLetra(4 + dia),
        valor: codigoATexto(valor),
        responsable: responsable || 'ADMIN',
        area: areaAsignada,
        origen: 'modalCambioTurno',
        registrarHistorial: true
      });
      return true;
  }, [config.appsScriptUrl, hojaSeleccionada, areaAsignada, responsable]);

  // ============================================
  // HISTORIAL DE CAMBIOS
  // ============================================
  const cargarHistorialCambios = useCallback(async () => {
    try {
      const rows = await readSheet(HOJA_CAMBIOS, 'A:I');
      const lista = [];
      for (let i = 1; i < rows.length; i++) {
        const c = rows[i];
        if (!c || !String(c[0] || '').trim()) continue;
        const turnoNuevo = String(c[6] || '').trim();
        lista.push({
          fecha: formatearFechaHistorial(c[0]), hora: String(c[1] || '').trim(),
          responsable: String(c[2] || '').trim() || 'ADMIN', trabajador: String(c[3] || '').trim(),
          dia: String(c[4] || '').trim(), turnoAnterior: String(c[5] || '').trim() || '-',
          turnoNuevo: turnoNuevo || '-', turnoNuevoCodigo: NOMBRE_A_CODIGO[turnoNuevo.toUpperCase()] || '',
          tipo: String(c[7] || '').trim() || 'APROBADO_SOLICITUD', area: String(c[8] || '').trim()
        });
      }
      setHistorialCambios(lista);
    } catch { console.error('Error al cargar historial'); }
  }, []);

  const handleAbrirHistorial = useCallback(() => { cargarHistorialCambios(); setModalHistorialAbierto(true); }, [cargarHistorialCambios]);

  const handleCambiarPassword = async (passwordActual, passwordNueva) => {
    try {
      const result = await apiClient.changePassword(passwordActual, passwordNueva);
      return { success: true, message: result.message };
    } catch (error) {
      return { success: false, error: error.message || 'Error al cambiar la contraseña' };
    }
  };

  const handleActualizarEstados = useCallback((ne) => {
    localStorage.setItem(`${STORAGE_ESTADOS}_${hojaSeleccionada}`, JSON.stringify(ne));
    if (ne[areaAsignada] === true && !esAdmin) setRolHabilitado(false);
    else if ((ne[areaAsignada] === false || ne[areaAsignada] === undefined) && !esAdmin) setRolHabilitado(true);
  }, [hojaSeleccionada, areaAsignada, esAdmin]);

  useEffect(() => {
    const handleRegistrarCambios = async (e) => {
      const { participantes } = e.detail;
      if (!participantes || participantes.length === 0) return;
      const totalCambios = participantes.reduce((acc, p) => acc + (p.cambios?.length || 0), 0);
      // Persistir cambios aprobados en CELDA_MODIFICADA (para el indicador verde)
      if (config.appsScriptUrl && hojaSeleccionada) {
        for (const p of participantes) {
          for (const c of (p.cambios || [])) {
            try {
              await postToAppsScript(config.appsScriptUrl, {
                accion: 'registrarCeldaModificada',
                hoja: hojaSeleccionada,
                fila: p.fila || 0,
                dia: c.dia || c.numero_dia || 0,
                valorAnterior: c.actual || '',
                valorNuevo: c.nuevo || '',
                responsable: 'SOLICITUD APROBADA',
                tipo: 'solicitud'
              });
            } catch { /* no-cors */ }
          }
        }
      }
      if (totalCambios > 0) mostrarToast(`${totalCambios} cambio(s) aplicados correctamente`, 'success');
    };
    window.addEventListener('registrar-cambios-aprobados', handleRegistrarCambios);
    return () => window.removeEventListener('registrar-cambios-aprobados', handleRegistrarCambios);
  }, [mostrarToast, config.appsScriptUrl, hojaSeleccionada]);

  // ============================================
  // GUARDAR FINAL
  // ============================================
  const handleGuardar = async () => {
    if (!config.appsScriptUrl) return;
    // Jefe: "Finalizar" cierra el rol del area. Admin: confirma que todo
    // quedo guardado (el cierre de areas se hace desde Control de areas).
    if (!esAdmin && !window.confirm('Finalizar el rol del area? Luego no podra editarlo.')) return;
    setGuardando(true);
    try {
      // Cada toque ya se envio por la cola; aqui se espera su confirmacion.
      const ok = await colaGuardado.vaciar();
      if (!ok) {
        mostrarToast('Aun hay cambios sin confirmar por el servidor. Revise la conexion; se seguiran reintentando.', 'error');
        return;
      }
      if (esAdmin) {
        mostrarToast('Todo guardado en el servidor', 'success');
        return;
      }
      await postToAppsScript(config.appsScriptUrl, {
        accion: 'marcarFinalizado', mes: hojaSeleccionada, area: areaAsignada
      });
      setCeldasModificadas(new Map());
      limpiarCeldasModificadasPersistidas();
      setRolHabilitado(false);
      actualizarEstadoArea(areaAsignada, true);
      mostrarToast('Rol finalizado y guardado', 'success');
    } catch (e) {
      mostrarToast(`No se pudo finalizar: ${e?.message || 'error de conexion'}`, 'error');
    } finally {
      setGuardando(false);
    }
  };

  // ============================================
  // VISTA DE USUARIO MEJORADA
  // ============================================
  const renderUsuarioVista = () => {
    const emp = personalFiltrado[0] || personal[0];
    if (!emp) return null;

    const firstDay = new Date(anioSeleccionado, mesSeleccionado - 1, 1).getDay();
    const offset = firstDay; // Domingo=0, Lunes=1, Martes=2, etc. (calendario Domingo-primero)
    const cells = [];
    
    for (let i = 0; i < offset; i++) cells.push({ empty: true, key: `e${i}` });
    for (let d = 1; d <= totalDiasMes; d++) {
      const cod = turnos[emp.id]?.[d] || '';
      const t = TURNO_MAP[cod];
      const fecha = new Date(anioSeleccionado, mesSeleccionado - 1, d);
      const dow = fecha.getDay();
      const esHoy = d === new Date().getDate() && mesSeleccionado === new Date().getMonth() + 1 && anioSeleccionado === new Date().getFullYear();
      const infoMod = celdasModificadas.get(`${emp.id}-${d}`);
      cells.push({
        empty: false, dia: d, cod, turno: t,
        esFinDeSemana: dow === 0 || dow === 6,
        esHoy,
        infoMod,
        key: d,
        diaSemana: dow
      });
    }
    while (cells.length % 7 !== 0) cells.push({ empty: true, key: `t${cells.length}` });

    const weeks = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

    let horas = 0, turnosCount = 0, francos = 0;
    for (let d = 1; d <= totalDiasMes; d++) {
      const cod = turnos[emp.id]?.[d] || '';
      const t = TURNO_MAP[cod];
      if (!t) continue;
      if (t.horas > 0) horas += t.horas;
      if (cod === 'F' || cod === 'FE') francos++;
      else if (t.horas > 0) turnosCount++;
    }

    const hexToRgba = (hex, alpha) => {
      if (!hex || !hex.startsWith('#')) return hex;
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    };

    return (
      <div className="flex-1 overflow-y-auto p-4">
        <div className="bg-white rounded-2xl border shadow-sm max-w-md mx-auto overflow-hidden">
          <div className="p-4 border-b">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0">
                <User className="w-6 h-6 text-gray-400" />
              </div>
              <div>
                <p className="text-sm font-bold text-gray-800">{emp.grado} {emp.nombre}</p>
                <p className="text-xs text-gray-400">DNI: {emp.dni}</p>
                <p className="text-xs text-emerald-600 font-medium">{horas}h este mes · {turnosCount} turnos</p>
              </div>
            </div>
            {!rolHabilitado && (
              <div className="mt-2 pt-2 border-t">
                <span className="text-xs text-gray-400">Solo consulta</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1 p-2 bg-gray-50/50">
            <div className="text-center p-2 bg-white rounded-lg border">
              <p className="text-lg font-bold text-gray-700">{turnosCount}</p>
              <p className="text-[10px] text-gray-400">Turnos</p>
            </div>
            <div className="text-center p-2 bg-white rounded-lg border">
              <p className="text-lg font-bold text-gray-700">{francos}</p>
              <p className="text-[10px] text-gray-400">Francos</p>
            </div>
            <div className="text-center p-2 bg-white rounded-lg border">
              <p className="text-lg font-bold" style={{ color: COLOR_PRIMARIO }}>{horas}h</p>
              <p className="text-[10px] text-gray-400">Horas</p>
            </div>
          </div>

          <div className="p-3">
            <div className="grid grid-cols-7 gap-1 mb-2">
              {DIAS_SEMANA_NOMBRES.map((d, i) => (
                <div key={i} className={`text-center text-[9px] font-semibold uppercase ${i === 0 || i === 6 ? 'text-gray-300' : 'text-gray-400'}`}>
                  {d}
                </div>
              ))}
            </div>

            {weeks.map((week, wi) => (
              <div key={wi} className="grid grid-cols-7 gap-1 mb-1">
                {week.map((cell) => {
                  if (cell.empty) return <div key={cell.key} className="aspect-square" />;
                  
                  const { dia, cod, turno, esFinDeSemana, esHoy, infoMod } = cell;
                  const bgColor = turno ? hexToRgba(turno.color, esFinDeSemana ? 0.35 : 0.5) : (esFinDeSemana ? '#f3f4f6' : '#ffffff');
                  
                  return (
                    <div
                      key={cell.key}
                      className={`group/celda relative aspect-square rounded-xl flex flex-col items-center justify-center transition-all ${esHoy ? 'ring-2 ring-emerald-500 ring-offset-1' : ''}`}
                      style={{ backgroundColor: bgColor }}
                    >
                      {infoMod && (
                        <>
                          <span className="absolute top-0.5 right-0.5 w-2 h-2 bg-emerald-500 rounded-full shadow-[0_0_4px_rgba(16,185,129,0.6)]" />
                          <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2 py-1.5 bg-gray-900 text-white text-[9px] rounded-lg shadow-xl opacity-0 invisible group-hover/celda:opacity-100 group-hover/celda:visible transition-all duration-200 pointer-events-none z-[9999] whitespace-nowrap border border-gray-700">
                            <div className="flex items-center gap-1.5">
                              <span className={`w-1.5 h-1.5 rounded-full ${infoMod.tipo === 'solicitud' ? 'bg-blue-400' : 'bg-emerald-400'}`} />
                              <span className="text-gray-400 line-through">{infoMod.turnoAnterior || infoMod.valorAnterior || '·'}</span>
                              <span className="text-gray-500">→</span>
                              <span className="font-semibold text-white">{infoMod.turnoNuevo || infoMod.valorNuevo || '·'}</span>
                            </div>
                          </div>
                        </>
                      )}
                      
                      <span className={`text-[11px] font-medium ${esHoy ? 'text-emerald-600 font-bold' : turno ? 'text-gray-700' : 'text-gray-300'}`}>
                        {dia}
                      </span>
                      {turno && (
                        <span className="text-[6px] font-bold leading-none mt-0.5" style={{ color: turno.texto }}>
                          {turno.nombre}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  // ============================================
  // RENDER
  // ============================================
  if (cargando) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="w-12 h-12 animate-spin mx-auto mb-4" style={{ color: COLOR_PRIMARIO }} />
          <p className="text-gray-500 font-medium">Cargando datos...</p>
          <p className="text-xs text-gray-400 mt-1">{areaAsignada}</p>
        </div>
      </div>
    );
  }

  if (errorCarga && !cargando) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="text-center max-w-md w-full">
          <XCircle className="w-16 h-16 text-red-400 mx-auto mb-4" />
          <h3 className="text-lg font-bold text-gray-800 mb-2">Error al cargar datos</h3>
          <p className="text-sm text-gray-600 mb-6">{errorCarga}</p>
          <button onClick={() => { setErrorCarga(null); setCargando(true); cargarDatos().finally(() => setCargando(false)); }} className="px-6 py-3 text-white rounded-xl font-bold flex items-center justify-center gap-2 mx-auto" style={{ backgroundColor: COLOR_PRIMARIO }}>
            <RefreshCw className="w-5 h-5" /> Reintentar
          </button>
        </div>
      </div>
    );
  }

  // ============================================
  // VISTA DE USUARIO
  // ============================================
  if ((esUsuario || vistaPropia) && personalFiltrado.length === 1) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col">
        <div className="text-white px-4 pt-4 pb-3 shadow-lg" style={{ backgroundColor: COLOR_PRIMARIO }}>
          <div className="flex items-center justify-between">
            <div className="min-w-0 flex-1 mr-3">
              <h1 className="text-lg font-bold truncate">Mi Rol</h1>
              <p className="text-xs text-white/70 truncate">{responsable}</p>
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <span className="text-[10px] font-medium px-2 py-1 rounded-full bg-white/20 text-white">Usuario</span>
              <button onClick={onSalir} className="p-1.5 hover:bg-white/20 rounded-lg"><X className="w-4 h-4" /></button>
            </div>
          </div>

          <div className="flex items-center justify-center gap-3 mt-3">
            <button onClick={() => navigateMonth(-1)} className="p-1.5 hover:bg-white/20 rounded-lg active:scale-90 transition-all">
              <ChevronLeft className="w-5 h-5" />
            </button>
            <select
              value={anioNavegacion}
              onChange={(e) => handleAnioChangeUsuario(parseInt(e.target.value))}
              className="bg-white/15 text-white text-xs font-bold px-2 py-1 rounded-lg border border-white/20 focus:outline-none"
            >
              {aniosNavMovil.map(a => <option key={a} value={a} className="text-gray-800">{a}</option>)}
            </select>
            <select
              value={mesNavegacion}
              onChange={(e) => handleMesChangeUsuario(parseInt(e.target.value))}
              className="bg-white/15 text-white text-xs font-bold px-3 py-1 rounded-lg border border-white/20 focus:outline-none"
            >
              {mesesNavMovil.map(m => <option key={m} value={m} className="text-gray-800">{MESES[m - 1]}</option>)}
            </select>
            <button onClick={() => navigateMonth(1)} className="p-1.5 hover:bg-white/20 rounded-lg active:scale-90 transition-all">
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
          <div className="text-center mt-1">
            <p className="text-xs text-white/50">
              {MESES[mesSeleccionado - 1]} {anioSeleccionado}
            </p>
          </div>
        </div>

        {renderUsuarioVista()}

        <div className="sticky bottom-0 bg-white border-t shadow-lg safe-area-bottom">
          <div className="px-4 py-2.5">
            <button onClick={() => { setVistaInicialSolicitud('registro'); setModalSolicitudAbierto(true); }}
              className="w-full py-3 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 active:scale-95 transition-all"
              style={{ backgroundColor: COLOR_PRIMARIO }}>
              <ArrowRightLeft className="w-4 h-4" /> Solicitud de cambio de turno
            </button>
          </div>
        </div>

        <ModalSolicitudCambioTurno
          isOpen={modalSolicitudAbierto}
          vistaInicial={vistaInicialSolicitud}
          onClose={() => setModalSolicitudAbierto(false)}
          config={config}
          hoja={hojaSeleccionada}
          mes={mesSeleccionado}
          anio={anioSeleccionado}
          area={areaAsignada}
          userName={user?.nombre || responsable || ''}
          userRol={user?.rol_principal ?? (user?.roles?.length ? Math.max(...user.roles) : 0)}
          userAreas={user?.areas || []}
          personal={personal}
          companeros={todoElPersonal}
          turnosMap={turnos}
          turnosTexto={turnosTexto}
        />
      </div>
    );
  }

  // ============================================
  // RENDER NORMAL
  // ============================================
  // Indicador de guardado (siempre visible para quien edita).
  const indicadorGuardado = (() => {
    const { pendientes, enviando, error } = estadoGuardado;
    if (error && pendientes > 0) {
      return { icono: CloudOff, texto: `${pendientes} sin guardar`, clase: 'bg-red-500 text-white', titulo: error };
    }
    if (pendientes > 0 || enviando) {
      return { icono: Loader2, texto: pendientes > 1 ? `Guardando ${pendientes}` : 'Guardando', clase: 'bg-white/20 text-white', girar: true, titulo: 'Enviando cambios al servidor' };
    }
    return { icono: Cloud, texto: 'Guardado', clase: 'bg-white/15 text-white/90', titulo: 'Todos los cambios estan guardados' };
  })();
  const IconoGuardado = indicadorGuardado.icono;
  const tituloArea = esAdmin
    ? (filtroArea === 'TODAS' ? 'Todas las areas' : filtroArea)
    : (esVisualizador && !(user?.areas || []).filter(Boolean).length ? 'Todas las areas' : areaAsignada);

  const accionesMenu = [
    esAdmin && { icono: Shield, texto: 'Control de areas (abrir / cerrar rol)', onClick: () => setMostrarPanelAdmin(true) },
    esAdmin && { icono: History, texto: 'Historial de cambios', onClick: handleAbrirHistorial },
    esAdmin && { icono: UserCog, texto: 'Administrar usuarios', onClick: () => setMostrarAdminUsuarios(true) },
    (esAdmin || esTramite) && onAbrirMesaPartes && { icono: FileText, texto: 'Mesa de Partes', badge: pendingMesaPartesCount, onClick: onAbrirMesaPartes },
    { icono: Printer, texto: 'Imprimir rol', onClick: () => setMostrarImpresion(true) },
    { icono: RefreshCw, texto: 'Recargar datos', onClick: () => { cargadoRef.current = false; cargarDatos(); } },
    { icono: Key, texto: 'Cambiar contrasena', onClick: () => setMostrarCambiarPassword(true) },
    { icono: LogOut, texto: 'Cerrar sesion', peligro: true, onClick: async () => {
      if (colaGuardado.estado.pendientes > 0) {
        mostrarToast('Guardando cambios antes de salir...', 'info');
        const ok = await colaGuardado.vaciar(20000);
        if (!ok && !window.confirm('Hay cambios que aun no se confirmaron. Quedaran guardados en este equipo y se enviaran al volver a ingresar. Salir igual?')) return;
      }
      onSalir();
    } },
  ].filter(Boolean);

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">

      {toast && (
        <div className="fixed top-3 left-3 right-3 z-[300] animate-slide-down pointer-events-none">
          <div className={`px-4 py-3 rounded-xl shadow-lg flex items-center gap-2 ${
            toast.tipo === 'success' ? 'bg-emerald-500 text-white' : toast.tipo === 'warning' ? 'bg-amber-500 text-white' : toast.tipo === 'info' ? 'bg-gray-800 text-white' : 'bg-red-500 text-white'
          }`}>
            {toast.tipo === 'error' ? <AlertTriangle className="w-4 h-4 flex-shrink-0" /> : <CheckCircle2 className="w-4 h-4 flex-shrink-0" />}
            <span className="text-sm font-medium">{toast.mensaje}</span>
          </div>
        </div>
      )}

      <div className="text-white px-4 pt-3 pb-3 shadow-lg" style={{ backgroundColor: COLOR_PRIMARIO }}>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h1 className="text-base font-bold truncate flex items-center gap-1.5">
              {esAdmin && <Shield className="w-4 h-4 text-yellow-200 flex-shrink-0" />}
              <span className="truncate">{tituloArea}</span>
            </h1>
            <p className="text-[11px] text-white/70 truncate">{responsable}</p>
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            {!esVisualizador && (
              <span title={indicadorGuardado.titulo} className={`text-[10px] font-semibold px-2 py-1 rounded-full flex items-center gap-1 ${indicadorGuardado.clase}`}>
                <IconoGuardado className={`w-3 h-3 ${indicadorGuardado.girar ? 'animate-spin' : ''}`} />
                {indicadorGuardado.texto}
              </span>
            )}
            <button onClick={() => { setVistaInicialSolicitud('lista'); setModalSolicitudAbierto(true); }} className="relative p-2 hover:bg-white/20 rounded-lg" title={esAdmin || esJefe ? 'Bandeja de solicitudes' : 'Mis solicitudes'} aria-label="Solicitudes">
              <Inbox className="w-5 h-5" />
              {pendingSolicitudesCount > 0 && <span className="absolute top-0 right-0 bg-red-500 text-white text-[9px] font-bold rounded-full min-w-[16px] h-4 flex items-center justify-center px-1">{pendingSolicitudesCount > 99 ? '99+' : pendingSolicitudesCount}</span>}
            </button>
            <button onClick={() => setMenuAbierto(true)} className="relative p-2 hover:bg-white/20 rounded-lg" title="Mas opciones" aria-label="Mas opciones">
              <MoreVertical className="w-5 h-5" />
              {(esAdmin || esTramite) && pendingMesaPartesCount > 0 && <span className="absolute top-1 right-1 w-2.5 h-2.5 bg-red-500 rounded-full" />}
            </button>
          </div>
        </div>

        <div className="flex items-center justify-center gap-2 mt-2.5">
          <button onClick={() => navigateMonth(-1)} className="p-2 hover:bg-white/20 rounded-lg active:scale-90 transition-all" aria-label="Mes anterior">
            <ChevronLeft className="w-5 h-5" />
          </button>
          <select
            value={mesNavegacion}
            onChange={(e) => handleMesChangeUsuario(parseInt(e.target.value))}
            className="bg-white/15 text-white text-sm font-bold px-2 py-1.5 rounded-lg border border-white/20 focus:outline-none"
          >
            {mesesNavMovil.map(m => <option key={m} value={m} className="text-gray-800">{MESES[m - 1]}</option>)}
          </select>
          <select
            value={anioNavegacion}
            onChange={(e) => handleAnioChangeUsuario(parseInt(e.target.value))}
            className="bg-white/15 text-white text-sm font-bold px-2 py-1.5 rounded-lg border border-white/20 focus:outline-none"
          >
            {aniosNavMovil.map(a => <option key={a} value={a} className="text-gray-800">{a}</option>)}
          </select>
          <button onClick={() => navigateMonth(1)} className="p-2 hover:bg-white/20 rounded-lg active:scale-90 transition-all" aria-label="Mes siguiente">
            <ChevronRight className="w-5 h-5" />
          </button>
          {(mesNavegacion !== mesActualNum || anioNavegacion !== anioActualNum) && (
            <button
              onClick={() => resetNavegacion(mesActualNum, anioActualNum)}
              className="text-[11px] font-semibold bg-white/20 px-2 py-1 rounded-lg whitespace-nowrap"
            >
              Hoy
            </button>
          )}
        </div>

        <div className="flex items-center justify-between mt-2 gap-2">
          <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${esVisualizador ? 'bg-sky-400/30' : rolHabilitado ? 'bg-white/20' : 'bg-red-400/40'}`}>
            {esVisualizador ? 'Solo lectura' : (rolHabilitado ? 'Rol abierto' : 'Rol cerrado')}
          </span>
          <p className="text-[10px] text-white/60 truncate">
            {personalFiltrado.length}{personalFiltrado.length !== personal.length ? ` de ${personal.length}` : ''} personal · {totalDiasMes} dias
          </p>
        </div>
      </div>

      {appsScriptError && (
        <div className="px-3 py-2 bg-amber-100 border-b-2 border-amber-300 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
          <p className="text-[11px] font-medium text-amber-800"><strong>Apps Script:</strong> {appsScriptError}</p>
        </div>
      )}

      {!esVisualizador && estadoGuardado.error && estadoGuardado.pendientes > 0 && (
        <div className="px-4 py-2 bg-red-50 border-b border-red-200 flex items-center gap-2">
          <CloudOff className="w-4 h-4 text-red-500 flex-shrink-0" />
          <p className="text-[11px] text-red-700 flex-1">
            <strong>{estadoGuardado.pendientes} cambio(s) pendientes.</strong> {estadoGuardado.error} No se pierden: quedan en este equipo.
          </p>
          <button onClick={() => colaGuardado.vaciar()} className="text-[11px] font-bold text-red-700 underline flex-shrink-0">Reintentar</button>
        </div>
      )}

      {(esVisualizador || esJefe) && (
        <div className="bg-white border-b border-gray-200 px-4 pt-2">
          <div className="flex rounded-xl bg-gray-100 p-1 text-xs font-bold">
            <button onClick={() => setVistaPropia(false)} className={`flex-1 py-1.5 rounded-lg truncate ${!vistaPropia ? 'bg-white shadow text-gray-800' : 'text-gray-500'}`}>
              {areaAsignada && areaAsignada !== 'TODAS' ? areaAsignada : 'Todas'}
            </button>
            <button onClick={() => setVistaPropia(true)} className={`flex-1 py-1.5 rounded-lg ${vistaPropia ? 'bg-white shadow text-gray-800' : 'text-gray-500'}`}>
              Mi rol
            </button>
          </div>
        </div>
      )}

      <div className="bg-white border-b border-gray-200 px-4 py-2.5 space-y-2">
        {esAdmin && areasConConteo.length > 0 && (
          <select
            value={filtroArea}
            onChange={(e) => { setFiltroArea(e.target.value); setSeleccionados(new Set()); }}
            className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold text-gray-700 bg-gray-50 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            aria-label="Filtrar por area"
          >
            <option value="TODAS">Todas las areas ({personal.length})</option>
            {areasConConteo.map(([a, n]) => <option key={a} value={a}>{a} ({n})</option>)}
          </select>
        )}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por nombre, grado o DNI..."
            className="w-full pl-9 pr-10 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 bg-white"
          />
          {busqueda && <button onClick={() => setBusqueda('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 p-1" aria-label="Limpiar busqueda"><X className="w-4 h-4" /></button>}
        </div>
      </div>

      <div className="sticky top-0 z-20 bg-white border-b border-gray-100 shadow-sm">
        <div className="px-3 py-1.5 flex items-center justify-between">
          <button onClick={() => setSemanaActual(s => Math.max(0, s - 1))} disabled={semanaActual === 0} className="p-2 hover:bg-gray-100 rounded-lg disabled:opacity-30 active:scale-90 transition-all" aria-label="Semana anterior">
            <ChevronLeft className="w-5 h-5 text-gray-500" />
          </button>
          <div className="flex flex-col items-center">
            <span className="text-sm font-semibold text-gray-700 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-gray-400" />
              {diasSemana[0]?.dia} - {diasSemana[diasSemana.length - 1]?.dia} {MESES[mesSeleccionado - 1]}
            </span>
            <div className="flex gap-1 mt-1">
              {Array.from({ length: totalSemanas }).map((_, i) => (
                <button key={i} onClick={() => setSemanaActual(i)} aria-label={`Semana ${i + 1}`} className={`h-1.5 rounded-full transition-all ${i === semanaActual ? 'w-6 bg-emerald-500' : 'w-2.5 bg-gray-200'}`} />
              ))}
            </div>
          </div>
          <button onClick={() => setSemanaActual(s => Math.min(totalSemanas - 1, s + 1))} disabled={semanaActual >= totalSemanas - 1} className="p-2 hover:bg-gray-100 rounded-lg disabled:opacity-30 active:scale-90 transition-all" aria-label="Semana siguiente">
            <ChevronRight className="w-5 h-5 text-gray-500" />
          </button>
        </div>
      </div>

      {menuAbierto && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-end justify-center z-[260]" onClick={() => setMenuAbierto(false)}>
          <div className="bg-white rounded-t-2xl w-full max-w-md pb-4 shadow-2xl safe-area-bottom" onClick={e => e.stopPropagation()}>
            <div className="w-10 h-1 bg-gray-300 rounded-full mx-auto mt-2 mb-1" />
            <p className="px-5 pt-2 pb-1 text-[11px] font-semibold text-gray-400 uppercase">{responsable}</p>
            {accionesMenu.map((a, i) => {
              const Icono = a.icono;
              return (
                <button key={i} onClick={() => { setMenuAbierto(false); a.onClick(); }}
                  className={`w-full px-5 py-3.5 flex items-center gap-3 text-left text-sm font-medium active:bg-gray-100 ${a.peligro ? 'text-red-600' : 'text-gray-700'}`}>
                  <Icono className={`w-5 h-5 ${a.peligro ? 'text-red-500' : 'text-gray-400'}`} />
                  <span className="flex-1">{a.texto}</span>
                  {a.badge > 0 && <span className="bg-red-500 text-white text-[10px] font-bold rounded-full min-w-[20px] h-5 flex items-center justify-center px-1.5">{a.badge > 99 ? '99+' : a.badge}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {rolHabilitado && seleccionados.size > 0 && (
        <div className="bg-emerald-50/70 border-b border-emerald-100 px-4 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-bold text-emerald-700 flex-shrink-0">{seleccionados.size} sel.</span>
              <button onClick={seleccionarTodos} className="text-[10px] font-medium text-emerald-600 hover:underline flex-shrink-0">Todos</button>
              <button onClick={limpiarSeleccion} className="text-[10px] font-medium text-gray-400 hover:underline flex-shrink-0">Cancelar</button>
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <button onClick={limpiarTurnosSeleccionados} className="p-1.5 text-red-400 hover:bg-red-50 rounded-lg"><Trash2 className="w-3.5 h-3.5" /></button>
              <button onClick={() => setModoPatron(true)} className="px-2.5 py-1.5 text-[10px] font-bold text-emerald-700 bg-white border border-emerald-200 rounded-lg active:scale-95 transition-all">Patron</button>
              <button onClick={aplicarTurnoSeleccion} className="px-3 py-1.5 text-[10px] font-bold text-white rounded-lg active:scale-95 transition-all" style={{ backgroundColor: COLOR_PRIMARIO }}>Aplicar</button>
            </div>
          </div>
          <div className="flex items-center gap-1.5 mt-2 overflow-x-auto scrollbar-hide">
            {DIAS_SEMANA_NOMBRES.map((inicial, di) => {
              const sel = diasSeleccionadosSemana.includes(di);
              return (<button key={di} onClick={() => toggleDiaSemana(di)} className={`w-9 h-9 rounded-lg text-[11px] font-bold flex-shrink-0 border transition-all active:scale-90 ${sel ? 'bg-emerald-500 text-white border-emerald-500' : 'bg-white text-gray-400 border-gray-200'}`}>{inicial}</button>);
            })}
            <div className="w-px h-5 bg-emerald-100 mx-1 flex-shrink-0" />
            {[{ nombre: 'L-V', dias: [1, 2, 3, 4, 5] }, { nombre: 'FDS', dias: [0, 6] }, { nombre: 'Todos', dias: [0, 1, 2, 3, 4, 5, 6] }].map(g => (
              <button key={g.nombre} onClick={() => seleccionarGrupo(g)} className="px-2.5 h-9 rounded-lg text-[10px] font-semibold text-gray-500 bg-gray-50 border border-gray-200 flex-shrink-0 active:scale-95 transition-all">{g.nombre}</button>
            ))}
            <span className="text-[10px] text-gray-400 ml-auto flex-shrink-0">{diasAfectados.length} dia{diasAfectados.length !== 1 ? 's' : ''}</span>
          </div>
        </div>
      )}

      <div className="flex-1 px-3 py-3 space-y-3" onTouchStart={onTouchStartLista} onTouchEnd={onTouchEndLista}>
        {totalFrancosInvalidos > 0 && rolHabilitado && !francosDescartados && (
          <div className="px-4 py-3 rounded-xl text-sm font-medium bg-red-50 border-2 border-red-200 flex items-center gap-2 cursor-pointer hover:bg-red-100 transition-colors" onClick={() => setMostrarModalFrancos(true)}>
            <AlertTriangle className="w-4 h-4 text-red-500 flex-shrink-0" />
            <span className="text-red-700 text-xs"><strong>{totalFrancosInvalidos}</strong> con 3+ francos ({totalInfraccionesFrancos} infracciones)</span>
            <span className="text-xs text-red-500 underline ml-auto flex-shrink-0">Ver</span>
            <button onClick={(e) => { e.stopPropagation(); descartarFrancos(); }} className="ml-2 px-2 py-1 text-xs text-red-600 border border-red-300 rounded hover:bg-red-200 transition-colors flex-shrink-0">Ocultar</button>
          </div>
        )}

        {personalFiltrado.length === 0 ? (
          <div className="text-center py-16"><User className="w-16 h-16 text-gray-200 mx-auto mb-4" /><p className="text-gray-400 font-medium">Sin resultados</p></div>
        ) : (
          <>
            {personalFiltrado.slice(0, limiteVisible).map(emp => (
              <FilaEmpleado
                key={emp.id}
                emp={emp}
                turnosEmp={turnos[emp.id]}
                slots={slotsSemana}
                celdasModificadas={celdasModificadas}
                seleccionado={seleccionados.has(emp.id)}
                francosInvalidos={idsConFrancosInvalidos.has(emp.id)}
                rolHabilitado={rolHabilitado}
                esAdmin={esAdmin}
                onToggle={toggleSeleccion}
                onDia={handleDiaClick}
                onKey={handleKeyDownCelda}
                onCambio={handleAbrirModalCambio}
              />
            ))}
            {personalFiltrado.length > limiteVisible && (
              <button
                onClick={() => setLimiteVisible(l => l + 40)}
                className="w-full py-3 text-sm font-semibold text-emerald-700 bg-white border border-emerald-200 rounded-2xl active:scale-95 transition-all"
              >
                Mostrar mas ({personalFiltrado.length - limiteVisible} restantes)
              </button>
            )}
          </>
        )}
      </div>

      {rolHabilitado && (
        <div className="sticky bottom-0 z-30 bg-white border-t shadow-lg safe-area-bottom">
          <p className="px-4 pt-1.5 text-[10px] text-gray-500 truncate">
            Toca un dia para poner <strong className="text-gray-700">{TURNO_MAP[turnoActivo]?.nombre || turnoActivo}</strong> · tocalo otra vez para quitarlo
          </p>
          <div className="px-3 py-1.5 flex items-center gap-1.5 overflow-x-auto scrollbar-hide">
            <span className="text-[10px] text-gray-400 mr-1 flex-shrink-0 font-medium">Turno:</span>
            {todosLosTurnos.map(codigo => {
              const t = TURNO_MAP[codigo];
              if (!t) return null;
              const activo = turnoActivo === codigo;
              return (
                <button key={codigo} onClick={() => setTurnoActivo(codigo)}
                  className={`flex-shrink-0 w-10 h-10 rounded-xl text-[11px] font-bold transition-all active:scale-90 ${activo ? 'ring-2 ring-emerald-500 scale-110 shadow-md' : 'opacity-70'}`}
                  style={{ backgroundColor: t.color, color: t.texto }}>{codigo}</button>
              );
            })}
          </div>
          <div className="px-4 py-2.5 border-t flex gap-2">
            <button onClick={() => setModalDescansoAbierto(true)}
              className="flex-1 py-2.5 text-blue-600 bg-blue-50 rounded-xl text-sm font-bold flex items-center justify-center gap-2 active:scale-95 transition-all">
              <FileText className="w-4 h-4" /> Descanso
            </button>
            <button onClick={() => { setVistaInicialSolicitud('registro'); setModalSolicitudAbierto(true); }}
              className="flex-1 py-2.5 text-gray-600 bg-gray-100 rounded-xl text-sm font-bold flex items-center justify-center gap-2 active:scale-95 transition-all">
              <FileText className="w-4 h-4" /> Solicitud
            </button>
            <button onClick={handleGuardar} disabled={guardando}
              className="flex-1 py-2.5 text-white rounded-xl text-sm font-bold disabled:opacity-50 flex items-center justify-center gap-2 active:scale-95 transition-all"
              style={{ backgroundColor: COLOR_PRIMARIO }}>
              {guardando
                ? <><Loader2 className="w-4 h-4 animate-spin" /> Guardando...</>
                : <><Save className="w-4 h-4" /> {esAdmin ? (estadoGuardado.pendientes ? `Guardar (${estadoGuardado.pendientes})` : 'Guardado') : 'Finalizar'}</>}
            </button>
          </div>
        </div>
      )}

      {modoPatron && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-end justify-center z-[250]" onClick={() => setModoPatron(false)}>
          <div className="bg-white rounded-t-2xl w-full max-w-md p-4 pb-6 shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-bold text-gray-800">Patron rotativo</h3>
              <button onClick={() => setModoPatron(false)} className="p-2 hover:bg-gray-100 rounded-lg"><X className="w-4 h-4" /></button>
            </div>
            <p className="text-[10px] text-gray-400 mb-3">Se repetira sobre {diasAfectados.length} dia(s) · {seleccionados.size} personal.</p>
            <div className="flex gap-2 flex-wrap mb-4">
              {patronRotativo.map((codigo, i) => {
                const t = TURNO_MAP[codigo];
                return (
                  <select key={i} value={codigo} onChange={(e) => setPatronRotativo(prev => prev.map((c, idx) => idx === i ? e.target.value : c))}
                    className="h-10 px-3 rounded-xl text-[11px] font-bold border border-gray-200 bg-white focus:outline-none" style={{ color: t?.texto, backgroundColor: t?.color }}>
                    {todosLosTurnos.map(c => <option key={c} value={c} style={{ color: TURNO_MAP[c]?.texto, backgroundColor: TURNO_MAP[c]?.color }}>{c}</option>)}
                  </select>
                );
              })}
              {patronRotativo.length < 7 && (
                <button onClick={() => setPatronRotativo(prev => [...prev, 'M'])} className="h-10 px-4 rounded-xl text-[11px] font-medium text-gray-500 border border-dashed border-gray-300 active:scale-95 transition-all">+</button>
              )}
            </div>
            <button onClick={aplicarPatronRotativo} disabled={diasAfectados.length === 0 || seleccionados.size === 0}
              className="w-full py-3 text-white rounded-xl text-sm font-bold disabled:opacity-50 flex items-center justify-center gap-2 active:scale-95 transition-all" style={{ backgroundColor: COLOR_PRIMARIO }}>
              <CheckCircle2 className="w-4 h-4" /> Aplicar patron
            </button>
          </div>
        </div>
      )}

      {esAdmin && (
        <ModalCambioTurno 
          isOpen={modalCambioAbierto} onClose={() => setModalCambioAbierto(false)} 
          trabajador={trabajadorSeleccionado} turnos={turnos} 
          mes={mesSeleccionado} anio={anioSeleccionado} responsable={responsable} 
          onRegistrarCambio={registrarCambioTurno}
          onGuardarCelda={guardarCeldaConRegistro}
        />
      )}

      {esAdmin && (
        <ModalHistorial isOpen={modalHistorialAbierto} onClose={() => setModalHistorialAbierto(false)} historialCambios={historialCambios} />
      )}

      {esAdmin && (
        <PanelControlAdmin
          isOpen={mostrarPanelAdmin} onClose={() => setMostrarPanelAdmin(false)}
          areas={todasLasAreas} config={config} onActualizar={handleActualizarEstados}
          hojaSeleccionada={hojaSeleccionada} hojasDisponibles={hojasDisponibles}
        />
      )}

      <ModalSolicitudCambioTurno
        isOpen={modalSolicitudAbierto}
        vistaInicial={vistaInicialSolicitud}
        onClose={() => setModalSolicitudAbierto(false)}
        config={config}
        hoja={hojaSeleccionada}
        mes={mesSeleccionado}
        anio={anioSeleccionado}
        area={esAdmin ? (filtroArea !== 'TODAS' ? filtroArea : (todasLasAreas[0] || areaAsignada)) : areaAsignada}
        userName={user?.nombre || responsable || 'ADMIN'}
        userRol={user?.rol_principal ?? (user?.roles?.length ? Math.max(...user.roles) : 0)}
        userAreas={user?.areas || []}
        personal={personal}
        companeros={todoElPersonal}
        turnosMap={turnos}
        turnosTexto={turnosTexto}
      />

      <ModalDescansoMedico
        isOpen={modalDescansoAbierto}
        onClose={() => setModalDescansoAbierto(false)}
        personal={personal}
        medicos={medicos}
        config={config}
        onGuardarDescanso={guardarDescansoMedico}
        onSuccess={(t) => mostrarToast(t?.titulo ? `${t.titulo}: ${t.mensaje}` : String(t?.mensaje || t || ''), t?.tipo || 'success')}
      />

      <ModalFrancosInvalidos
        isOpen={mostrarModalFrancos}
        onClose={() => setMostrarModalFrancos(false)}
        francosInvalidos={francosInvalidos}
        personal={personal}
        onIrAFila={(empId) => {
          setMostrarModalFrancos(false);
          const el = document.querySelector(`[data-empleado-id="${empId}"]`);
          if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.add('ring-2', 'ring-red-400'); setTimeout(() => el.classList.remove('ring-2', 'ring-red-400'), 2000); }
        }}
      />

      <ImpresionRol
        isOpen={mostrarImpresion}
        onClose={() => setMostrarImpresion(false)}
        area={areaAsignada}
        mes={mesSeleccionado}
        anio={anioSeleccionado}
        personal={personalFiltrado}
        turnos={turnos}
        responsable={responsable}
        totalDiasMes={totalDiasMes}
      />

      {/* Modal Cambiar Contraseña - Todos los usuarios */}
      <ModalCambiarPassword
        isOpen={mostrarCambiarPassword}
        onClose={() => setMostrarCambiarPassword(false)}
        onCambiarPassword={handleCambiarPassword}
        usuarioNombre={responsable}
      />

      {/* Panel Admin Usuarios - Solo admin */}
      {esAdmin && (
        <PanelAdminUsuariosOCR
          isOpen={mostrarAdminUsuarios}
          onClose={() => setMostrarAdminUsuarios(false)}
        />
      )}
    </div>
  );
};

export default React.memo(MobileRolView);