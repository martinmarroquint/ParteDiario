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
  Search, X, Save, CheckCircle2, AlertTriangle, User, Loader2, Shield, FileText, Inbox,
  History, RefreshCw, XCircle, Trash2, ArrowLeft, Repeat, Stethoscope, LayoutGrid,
  ArrowRightLeft, Key, UserCog, MoreVertical, CloudOff, Cloud, LogOut, Printer, Info, Lock, Eye,
  ChevronDown, ClipboardList, Umbrella
} from 'lucide-react';
import {
  SEMANA, slotsSemana as calcularSlotsSemana, semanaInicial, semanaDelDia, totalSemanasMes, rangoSemana,
} from './movil/calendario';
import {
  FilaEmpleado, CabeceraSemana, NavegadorMes, SelectorMes, PaletaTurnos, VistaMiRol,
  HojaInferior, EsqueletoLista, vibrar, SelectorArea, FranjaGuardia,
} from './movil/MovilUI';

/** Dia con el que abre un mes: hoy si es el mes actual; si no, el 1. */
const diaInicialMes = (mes, anio) => {
  const h = new Date();
  return h.getMonth() + 1 === mes && h.getFullYear() === anio ? h.getDate() : 1;
};
/** Turnos que siempre aparecen en la barra rapida. */
const TURNOS_BASE = ['M', 'T', 'N', 'MT', 'F', '24', 'V', 'DM'];
import {
  TURNO_MAP, NOMBRE_A_CODIGO, HOJA_CAMBIOS, MESES, ANIOS, COLOR_PRIMARIO,
  DEFAULT_GOOGLE_CONFIG, postToAppsScript, readSheet, getSheetMetadata,
  ordenarPersonalPorGrado, esPersonalCivil,
  soloHojasMes, hojaInicialParaArea, hojaDelMesActual,
  nombreHoja, parseHoja, aniosDeHojas, mesesDeAnio, hojaVecina,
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
import ModalParteDiario from './roleservicio/ModalParteDiario';
import { personasDeGuardia } from './guardia';
import { ausentesDelDia } from './ausencias';
import ModalAusencias from './ModalAusencias';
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
      @keyframes sheet-up { from { transform: translateY(100%); } to { transform: translateY(0); } }
      .animate-sheet-up { animation: sheet-up 0.28s cubic-bezier(0.32, 0.72, 0, 1); }
      @keyframes lista-in { from { opacity: 0.35; } to { opacity: 1; } }
      .animate-lista-in { animation: lista-in 0.22s ease-out; }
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
  const [yaCargo, setYaCargo] = useState(false);
  const [selectorMesAbierto, setSelectorMesAbierto] = useState(false);
  const [paletaAbierta, setPaletaAbierta] = useState(false);
  const [selectorAreaAbierto, setSelectorAreaAbierto] = useState(false);
  const [mostrarParteDiario, setMostrarParteDiario] = useState(false);
  const [mostrarAusencias, setMostrarAusencias] = useState(false);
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
  /**
   * Cambia de mes. `destino`: null = hoy (o el 1), 'inicio' = dia 1,
   * 'fin' = ultimo dia (al retroceder dia a dia o semana a semana).
   */
  const resetNavegacion = useCallback((nuevoMes, nuevoAnio, destino = null) => {
    const dia = destino === 'fin' ? new Date(nuevoAnio, nuevoMes, 0).getDate()
      : destino === 'inicio' ? 1 : diaInicialMes(nuevoMes, nuevoAnio);
    setMesNavegacion(nuevoMes);
    setAnioNavegacion(nuevoAnio);
    setSemanaActual(semanaDelDia(nuevoAnio, nuevoMes, dia));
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

  /** Mes vecino que existe en el libro ({mes, anio}) o null. */
  const mesVecino = useCallback((direction) => {
    if (hojasDisponibles.length) {
      const h = hojaVecina(hojasDisponibles, nombreHoja(mesNavegacion, anioNavegacion), direction);
      return h ? parseHoja(h) : null;
    }
    let mes = mesNavegacion + direction, anio = anioNavegacion;
    if (mes < 1) { mes = 12; anio--; }
    if (mes > 12) { mes = 1; anio++; }
    return { mes, anio };
  }, [hojasDisponibles, mesNavegacion, anioNavegacion]);

  const navigateMonth = useCallback((direction, destino = null) => {
    // Salta a la pestana anterior/siguiente que exista (dic 2026 -> ene 2027).
    const p = mesVecino(direction);
    if (!p || (p.mes === mesNavegacion && p.anio === anioNavegacion)) return false;
    resetNavegacion(p.mes, p.anio, destino);
    return true;
  }, [mesVecino, mesNavegacion, anioNavegacion, resetNavegacion]);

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
      setYaCargo(true);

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
  // Semanas de LUNES a DOMINGO calculadas con el calendario real del mes/anio.
  const totalSemanas = useMemo(() => totalSemanasMes(anioSeleccionado, mesSeleccionado), [anioSeleccionado, mesSeleccionado]);
  const slotsSemana = useMemo(() => calcularSlotsSemana(anioSeleccionado, mesSeleccionado, semanaActual), [anioSeleccionado, mesSeleccionado, semanaActual]);
  const diasSemana = useMemo(() => slotsSemana.filter(s => !s.fuera), [slotsSemana]);
  // Dias de la semana visible a los que se aplica una accion en bloque.
  const diasAfectados = useMemo(
    () => diasSemana.filter(d => diasSeleccionadosSemana.includes(d.diaSemana)).map(d => d.dia),
    [diasSemana, diasSeleccionadosSemana],
  );

  const hoyFecha = new Date();
  const esMesHoy = hoyFecha.getMonth() + 1 === mesSeleccionado && hoyFecha.getFullYear() === anioSeleccionado;
  const hayMesAnterior = !!mesVecino(-1);
  const hayMesSiguiente = !!mesVecino(1);

  /** Semana anterior/siguiente; en los bordes pasa al mes vecino. */
  const irSemana = useCallback((delta) => {
    const n = semanaActual + delta;
    if (n >= 0 && n < totalSemanas) {
      setSemanaActual(n);
      return;
    }
    navigateMonth(delta, delta > 0 ? 'inicio' : 'fin');
  }, [semanaActual, totalSemanas, navigateMonth]);

  /** Volver a hoy (mismo mes: solo mueve dia/semana, sin recargar). */
  const irHoy = useCallback(() => {
    const h = new Date();
    if (h.getMonth() + 1 === mesNavegacion && h.getFullYear() === anioNavegacion) setSemanaActual(semanaInicial(mesNavegacion, anioNavegacion));
    else resetNavegacion(h.getMonth() + 1, h.getFullYear());
  }, [mesNavegacion, anioNavegacion, resetNavegacion]);

  const enHoy = esMesHoy && slotsSemana.some(s => s.esHoy);

  // De guardia hoy (oficial de permanencia y clase de dia), de todo el rol:
  // un jefe tambien ve quien esta de guardia aunque sea de otra area.
  const guardiaHoy = useMemo(() => {
    if (!esMesHoy) return [];
    const d = new Date().getDate();
    return personasDeGuardia(todoElPersonal, p => turnos[p.id]?.[d] || '');
  }, [esMesHoy, todoElPersonal, turnos]);

  // Vacaciones / descanso medico de HOY (del area que se ve; el admin, todo).
  const ausentesHoy = useMemo(() => {
    if (!esMesHoy) return null;
    const d = new Date().getDate();
    return ausentesDelDia(personal, p => turnos[p.id]?.[d] || '');
  }, [esMesHoy, personal, turnos]);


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

  const listaVisible = personalFiltrado;

  // Turnos de la barra rapida: los mas usados del mes + los basicos.
  // Se calculan al cargar el mes (no en cada toque) para que no se reordenen.
  const turnosRapidos = useMemo(() => {
    const cnt = new Map();
    Object.values(turnos).forEach(f => Object.values(f || {}).forEach(c => { if (c) cnt.set(c, (cnt.get(c) || 0) + 1); }));
    const top = [...cnt.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
    return [...new Set([...top.slice(0, 8), ...TURNOS_BASE])].filter(c => TURNO_MAP[c]).slice(0, 12);
  }, [personal]);

  // Deslizar el dedo a izquierda/derecha cambia de semana.
  const toqueRef = useRef(null);
  const deslizarRef = useRef(null);
  deslizarRef.current = irSemana;
  const onTouchStartLista = useCallback((e) => {
    const t = e.touches?.[0];
    toqueRef.current = t ? { x: t.clientX, y: t.clientY, ts: Date.now() } : null;
  }, []);
  const onTouchEndLista = useCallback((e) => {
    const ini = toqueRef.current; toqueRef.current = null;
    const t = e.changedTouches?.[0];
    if (!ini || !t) return;
    const dx = t.clientX - ini.x, dy = t.clientY - ini.y;
    if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6 || Date.now() - ini.ts > 600) return;
    deslizarRef.current?.(dx < 0 ? 1 : -1);
  }, []);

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
    vibrar();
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
    setSeleccionados(new Set(listaVisible.map(e => e.id)));
  }, [rolHabilitado, esAdmin, listaVisible]);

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
  // RENDER
  // ============================================
  if (cargando && !yaCargo) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 text-white" style={{ background: `linear-gradient(160deg, ${COLOR_PRIMARIO} 0%, #0f5f3f 100%)` }}>
        <div className="w-16 h-16 rounded-3xl bg-white/15 grid place-items-center">
          <Loader2 className="w-8 h-8 animate-spin" />
        </div>
        <div className="text-center">
          <p className="font-bold">Cargando rol de servicio</p>
          <p className="text-xs text-white/70 mt-1">{MESES[mesSeleccionado - 1]} {anioSeleccionado}{areaAsignada ? ` · ${areaAsignada}` : ''}</p>
        </div>
      </div>
    );
  }

  if (errorCarga && !cargando) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center max-w-sm w-full bg-white rounded-3xl border border-slate-200 p-6 shadow-sm">
          <XCircle className="w-14 h-14 text-rose-400 mx-auto mb-3" />
          <h3 className="text-lg font-bold text-slate-900 mb-1">No se pudo cargar el rol</h3>
          <p className="text-sm text-slate-500 mb-5">{errorCarga}</p>
          <button onClick={() => { setErrorCarga(null); cargadoRef.current = false; cargarDatos(); }} className="w-full h-12 text-white rounded-2xl font-bold flex items-center justify-center gap-2 active:scale-95 transition" style={{ backgroundColor: COLOR_PRIMARIO }}>
            <RefreshCw className="w-5 h-5" /> Reintentar
          </button>
          {!esMesHoy && (
            <button onClick={() => { setErrorCarga(null); irHoy(); }} className="w-full h-11 mt-2 rounded-2xl font-semibold text-slate-600 bg-slate-100 active:scale-95 transition">Ir al mes actual</button>
          )}
        </div>
      </div>
    );
  }

  // ---------- piezas compartidas ----------
  const indicadorGuardado = (() => {
    const { pendientes, enviando, error } = estadoGuardado;
    if (error && pendientes > 0) return { icono: CloudOff, texto: `${pendientes} sin guardar`, clase: 'bg-rose-500 text-white', titulo: error };
    if (pendientes > 0 || enviando) return { icono: Loader2, texto: pendientes > 1 ? `Guardando ${pendientes}` : 'Guardando', clase: 'bg-white/20 text-white', girar: true, titulo: 'Enviando cambios al servidor' };
    return { icono: Cloud, texto: 'Guardado', clase: 'bg-white/15 text-white/90', titulo: 'Todos los cambios estan guardados' };
  })();
  const IconoGuardado = indicadorGuardado.icono;

  const accionesMenu = [
    esAdmin && { icono: Shield, texto: 'Control de areas (abrir / cerrar rol)', onClick: () => setMostrarPanelAdmin(true) },
    esAdmin && { icono: History, texto: 'Historial de cambios', onClick: handleAbrirHistorial },
    esAdmin && { icono: UserCog, texto: 'Administrar usuarios', onClick: () => setMostrarAdminUsuarios(true) },
    (esAdmin || esTramite) && onAbrirMesaPartes && { icono: FileText, texto: 'Mesa de Partes', badge: pendingMesaPartesCount, onClick: onAbrirMesaPartes },
    { icono: Inbox, texto: esAdmin || esJefe ? 'Bandeja de solicitudes' : 'Mis solicitudes', badge: pendingSolicitudesCount, onClick: () => { setVistaInicialSolicitud('lista'); setModalSolicitudAbierto(true); } },
    { icono: ClipboardList, texto: 'Parte diario (rol del día)', onClick: () => setMostrarParteDiario(true) },
    !esUsuario && { icono: Umbrella, texto: 'Vacaciones y descansos del mes', onClick: () => setMostrarAusencias(true) },
    { icono: Printer, texto: 'Imprimir rol', onClick: () => setMostrarImpresion(true) },
    { icono: RefreshCw, texto: 'Recargar datos', onClick: () => { cargadoRef.current = false; cargarDatos(); } },
    { icono: Key, texto: 'Cambiar contraseña', onClick: () => setMostrarCambiarPassword(true) },
    { icono: LogOut, texto: 'Cerrar sesión', peligro: true, onClick: async () => {
      if (colaGuardado.estado.pendientes > 0) {
        mostrarToast('Guardando cambios antes de salir...', 'info');
        const ok = await colaGuardado.vaciar(20000);
        if (!ok && !window.confirm('Hay cambios que aun no se confirmaron. Quedaran guardados en este equipo y se enviaran al volver a ingresar. Salir igual?')) return;
      }
      onSalir();
    } },
  ].filter(Boolean);

  const toastEl = toast && (
    <div className="fixed top-[max(env(safe-area-inset-top),12px)] left-3 right-3 z-[300] animate-slide-down pointer-events-none flex justify-center" role="status" aria-live="polite">
      <div className={`max-w-md w-full px-4 py-3 rounded-2xl shadow-xl flex items-center gap-2.5 ${
        toast.tipo === 'success' ? 'bg-emerald-600 text-white' : toast.tipo === 'warning' ? 'bg-amber-500 text-white' : toast.tipo === 'info' ? 'bg-slate-900 text-white' : 'bg-rose-600 text-white'}`}>
        {toast.tipo === 'error' || toast.tipo === 'warning' ? <AlertTriangle className="w-5 h-5 flex-shrink-0" /> : toast.tipo === 'info' ? <Info className="w-5 h-5 flex-shrink-0" /> : <CheckCircle2 className="w-5 h-5 flex-shrink-0" />}
        <span className="text-sm font-semibold">{toast.mensaje}</span>
      </div>
    </div>
  );

  const cabecera = ({ titulo, subtitulo, icono = null, atras = null, mostrarHoy, derecha = null }) => (
    <header className="text-white px-3 pb-3 pt-[max(env(safe-area-inset-top),10px)]" style={{ background: `linear-gradient(160deg, ${COLOR_PRIMARIO} 0%, #12704a 100%)` }}>
      <div className="flex items-center gap-1.5">
        {atras && (
          <button onClick={atras} className="w-10 h-10 -ml-1 grid place-items-center rounded-full active:bg-white/20" aria-label="Volver"><ArrowLeft className="w-5 h-5" /></button>
        )}
        <div className="min-w-0 flex-1 pl-1">
          <h1 className="text-[17px] font-extrabold truncate flex items-center gap-1.5 leading-tight">{icono}<span className="truncate">{titulo}</span></h1>
          <p className="text-[12px] text-white/75 truncate flex items-center gap-1">{subtitulo}</p>
        </div>
        {derecha}
        <button onClick={() => setMostrarParteDiario(true)} className="w-10 h-10 grid place-items-center rounded-full active:bg-white/20" aria-label="Parte diario (rol de servicio del día)" title="Parte diario">
          <ClipboardList className="w-5 h-5" />
        </button>
        <button onClick={() => setMenuAbierto(true)} className="relative w-10 h-10 grid place-items-center rounded-full active:bg-white/20" aria-label="Mas opciones">
          <MoreVertical className="w-5 h-5" />
          {(pendingSolicitudesCount > 0 || ((esAdmin || esTramite) && pendingMesaPartesCount > 0)) && <span className="absolute top-2 right-2 w-2.5 h-2.5 bg-rose-500 rounded-full ring-2 ring-emerald-700" />}
        </button>
      </div>
      <div className="mt-2.5">
        <NavegadorMes
          mes={mesSeleccionado} anio={anioSeleccionado}
          onPrev={() => navigateMonth(-1)} onNext={() => navigateMonth(1)}
          puedePrev={hayMesAnterior} puedeNext={hayMesSiguiente}
          onAbrirSelector={() => setSelectorMesAbierto(true)}
          mostrarHoy={mostrarHoy} onHoy={irHoy}
        />
      </div>
    </header>
  );

  const hojasComunes = (
    <>
      <ModalParteDiario isOpen={mostrarParteDiario} onClose={() => setMostrarParteDiario(false)} />
      <ModalAusencias isOpen={mostrarAusencias} onClose={() => setMostrarAusencias(false)}
        personal={personal} turnos={turnos} mes={mesSeleccionado} anio={anioSeleccionado}
        areaInicial={esAdmin ? (filtroArea !== 'TODAS' ? filtroArea : '') : ''} />
      {esAdmin && (
        <SelectorArea
          abierto={selectorAreaAbierto} onClose={() => setSelectorAreaAbierto(false)}
          areas={areasConConteo} valor={filtroArea} total={personal.length}
          onElegir={(a) => { setFiltroArea(a); setSeleccionados(new Set()); }}
        />
      )}
      <SelectorMes
        abierto={selectorMesAbierto} onClose={() => setSelectorMesAbierto(false)}
        mes={mesSeleccionado} anio={anioSeleccionado} anios={aniosNavMovil}
        mesesDisponibles={(a) => (hojasDisponibles.length ? mesesDeAnio(hojasDisponibles, a) : MESES.map((_, i) => i + 1))}
        onElegir={(m, a) => { if (m !== mesNavegacion || a !== anioNavegacion) resetNavegacion(m, a); }}
      />
      <HojaInferior abierto={menuAbierto} onClose={() => setMenuAbierto(false)} titulo={responsable || 'Opciones'} subtitulo={esAdmin ? 'Administrador' : esJefe ? `Jefe · ${areaAsignada}` : esVisualizador ? 'Solo lectura' : areaAsignada}>
        <div className="pb-4">
          {accionesMenu.map((a, i) => {
            const Icono = a.icono;
            return (
              <button key={i} onClick={() => { setMenuAbierto(false); a.onClick(); }}
                className={`w-full px-5 h-14 flex items-center gap-3.5 text-left text-[15px] font-semibold active:bg-slate-50 ${a.peligro ? 'text-rose-600' : 'text-slate-800'}`}>
                <span className={`w-9 h-9 rounded-xl grid place-items-center ${a.peligro ? 'bg-rose-50' : 'bg-slate-100'}`}><Icono className={`w-[18px] h-[18px] ${a.peligro ? 'text-rose-500' : 'text-slate-500'}`} /></span>
                <span className="flex-1">{a.texto}</span>
                {a.badge > 0 && <span className="bg-rose-500 text-white text-[11px] font-bold rounded-full min-w-[22px] h-[22px] grid place-items-center px-1.5">{a.badge > 99 ? '99+' : a.badge}</span>}
              </button>
            );
          })}
        </div>
      </HojaInferior>
    </>
  );

  // ============================================
  // VISTA "MI ROL" (usuario, o jefe/lector viendo su propio horario)
  // ============================================
  if ((esUsuario || vistaPropia) && (personalFiltrado.length === 1 || cargando)) {
    const emp = personalFiltrado[0];
    return (
      <div className="min-h-screen bg-slate-100 flex flex-col">
        {toastEl}
        {cabecera({
          titulo: 'Mi rol',
          subtitulo: responsable,
          atras: vistaPropia && !esUsuario ? () => setVistaPropia(false) : null,
          mostrarHoy: !esMesHoy,
        })}
        <FranjaGuardia guardia={guardiaHoy} ausentes={ausentesHoy} onAbrir={() => setMostrarParteDiario(true)} onAusencias={() => setMostrarAusencias(true)} />
        {cargando || !emp ? (
          <div className="p-4 space-y-3 max-w-md w-full mx-auto animate-pulse">
            <div className="h-36 rounded-3xl bg-white" /><div className="h-24 rounded-3xl bg-white" /><div className="h-80 rounded-3xl bg-white" />
          </div>
        ) : (
          <div className="flex-1 flex flex-col" onTouchStart={onTouchStartLista} onTouchEnd={(e) => {
            const ini = toqueRef.current; toqueRef.current = null;
            const t = e.changedTouches?.[0];
            if (!ini || !t) return;
            const dx = t.clientX - ini.x, dy = t.clientY - ini.y;
            if (Math.abs(dx) < 80 || Math.abs(dy) > Math.abs(dx) * 0.6 || Date.now() - ini.ts > 600) return;
            navigateMonth(dx < 0 ? 1 : -1);
          }}>
            <VistaMiRol emp={emp} turnosEmp={turnos[emp.id] || {}} anio={anioSeleccionado} mes={mesSeleccionado} celdasModificadas={celdasModificadas} />
          </div>
        )}

        <div className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 safe-area-bottom">
          <div className="max-w-md mx-auto px-4 py-3">
            <button onClick={() => { setVistaInicialSolicitud('registro'); setModalSolicitudAbierto(true); }}
              className="w-full h-12 text-white rounded-2xl text-[15px] font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition shadow-lg shadow-emerald-900/10"
              style={{ backgroundColor: COLOR_PRIMARIO }}>
              <ArrowRightLeft className="w-5 h-5" /> Solicitar cambio de turno
            </button>
          </div>
        </div>

        {hojasComunes}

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
        <ImpresionRol
          isOpen={mostrarImpresion} onClose={() => setMostrarImpresion(false)}
          area={areaAsignada} mes={mesSeleccionado} anio={anioSeleccionado}
          personal={personalFiltrado} turnos={turnos} responsable={responsable} totalDiasMes={totalDiasMes}
        />
        <ModalCambiarPassword
          isOpen={mostrarCambiarPassword} onClose={() => setMostrarCambiarPassword(false)}
          onCambiarPassword={handleCambiarPassword} usuarioNombre={responsable}
        />
      </div>
    );
  }

  // ============================================
  // VISTA PRINCIPAL (admin / jefe / lector)
  // ============================================
  const tituloArea = esAdmin
    ? (filtroArea === 'TODAS' ? 'Todas las áreas' : filtroArea)
    : (esVisualizador && !(user?.areas || []).filter(Boolean).length ? 'Todas las áreas' : areaAsignada);
  const estadoRol = esVisualizador
    ? <><Eye className="w-3 h-3" /> Solo lectura</>
    : rolHabilitado ? <><span className="w-1.5 h-1.5 rounded-full bg-emerald-300" /> Rol abierto</> : <><Lock className="w-3 h-3" /> Rol cerrado</>;
  const turnoAct = TURNO_MAP[turnoActivo];
  const chipsRapidos = turnosRapidos.includes(turnoActivo) ? turnosRapidos : [turnoActivo, ...turnosRapidos];
  const seleccionActiva = rolHabilitado && seleccionados.size > 0;
  const restantes = listaVisible.length - limiteVisible;

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col">
      {toastEl}

      {cabecera({
        titulo: tituloArea,
        icono: esAdmin ? <Shield className="w-4 h-4 text-amber-200 flex-shrink-0" /> : null,
        subtitulo: <>{estadoRol}<span className="opacity-60">·</span>{personalFiltrado.length} personas</>,
        mostrarHoy: !enHoy,
        derecha: !esVisualizador && (
          <span title={indicadorGuardado.titulo} className={`h-7 text-[11px] font-bold px-2.5 rounded-full flex items-center gap-1 ${indicadorGuardado.clase}`}>
            <IconoGuardado className={`w-3.5 h-3.5 ${indicadorGuardado.girar ? 'animate-spin' : ''}`} />
            <span className="hidden min-[360px]:inline">{indicadorGuardado.texto}</span>
          </span>
        ),
      })}

      {appsScriptError && (
        <div className="px-3 py-2 bg-amber-100 border-b border-amber-300 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
          <p className="text-[12px] font-medium text-amber-800"><strong>Apps Script:</strong> {appsScriptError}</p>
        </div>
      )}

      {!esVisualizador && estadoGuardado.error && estadoGuardado.pendientes > 0 && (
        <div className="px-3 py-2.5 bg-rose-50 border-b border-rose-200 flex items-center gap-2">
          <CloudOff className="w-4 h-4 text-rose-500 flex-shrink-0" />
          <p className="text-[12px] text-rose-800 flex-1 leading-snug">
            <strong>{estadoGuardado.pendientes} cambio(s) pendientes.</strong> {estadoGuardado.error} No se pierden: quedan en este equipo.
          </p>
          <button onClick={() => colaGuardado.vaciar()} className="h-8 px-3 rounded-lg bg-rose-600 text-white text-[12px] font-bold flex-shrink-0">Reintentar</button>
        </div>
      )}

      {/* Barra de herramientas: busqueda y area */}
      <div className="bg-white px-3 py-2.5 border-b border-slate-200 flex gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar nombre, grado o DNI"
            className="w-full h-11 pl-9 pr-9 rounded-xl bg-slate-100 text-[14px] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500/30"
          />
          {busqueda && <button onClick={() => setBusqueda('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 grid place-items-center text-slate-400" aria-label="Limpiar busqueda"><X className="w-4 h-4" /></button>}
        </div>
        {esAdmin && areasConConteo.length > 0 && (
          <button onClick={() => setSelectorAreaAbierto(true)} aria-label="Filtrar por area"
            className={`h-11 min-w-0 max-w-[42%] pl-3 pr-2 rounded-xl border flex items-center gap-1 text-[13px] font-bold ${filtroArea !== 'TODAS' ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-700'}`}>
            <span className="truncate">{filtroArea === 'TODAS' ? 'Áreas' : filtroArea}</span>
            <ChevronDown className="w-4 h-4 flex-shrink-0 opacity-60" />
          </button>
        )}
        {(esJefe || esVisualizador) && (
          <button onClick={() => setVistaPropia(true)} className="h-11 px-3.5 rounded-xl border border-slate-200 text-[13px] font-bold text-slate-700 active:bg-slate-50 flex-shrink-0">Mi rol</button>
        )}
      </div>

      <FranjaGuardia guardia={guardiaHoy} ausentes={ausentesHoy} onAbrir={() => setMostrarParteDiario(true)} onAusencias={() => setMostrarAusencias(true)} />

      <CabeceraSemana
        slots={slotsSemana} semana={semanaActual} totalSemanas={totalSemanas} rango={rangoSemana(slotsSemana)}
        onPrev={() => irSemana(-1)} onNext={() => irSemana(1)}
        onIr={(i) => irSemana(i - semanaActual)}
        puedePrev={semanaActual > 0 || hayMesAnterior} puedeNext={semanaActual < totalSemanas - 1 || hayMesSiguiente}
      />

      <main className="flex-1 px-3 pt-3 pb-4" onTouchStart={onTouchStartLista} onTouchEnd={onTouchEndLista}>
        {totalFrancosInvalidos > 0 && rolHabilitado && !francosDescartados && (
          <div className="mb-3 px-3 py-2.5 rounded-2xl bg-rose-50 border border-rose-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-500 flex-shrink-0" />
            <button onClick={() => setMostrarModalFrancos(true)} className="text-rose-800 text-[12px] text-left flex-1 leading-snug">
              <strong>{totalFrancosInvalidos}</strong> persona(s) con 3+ francos seguidos ({totalInfraccionesFrancos}) · <span className="underline font-bold">Ver</span>
            </button>
            <button onClick={descartarFrancos} className="w-8 h-8 grid place-items-center rounded-full text-rose-400 active:bg-rose-100 flex-shrink-0" aria-label="Ocultar aviso"><X className="w-4 h-4" /></button>
          </div>
        )}

        {cargando ? (
          <EsqueletoLista n={4} />
        ) : listaVisible.length === 0 ? (
          <div className="text-center py-16 px-6">
            <div className="w-16 h-16 rounded-3xl bg-white border border-slate-200 grid place-items-center mx-auto mb-3"><User className="w-8 h-8 text-slate-300" /></div>
            <p className="text-slate-700 font-bold">Sin resultados</p>
            <p className="text-sm text-slate-400 mt-1">{busqueda ? 'Prueba con otro nombre, grado o DNI.' : 'No hay personal para mostrar.'}</p>
            {busqueda && (
              <button onClick={() => setBusqueda('')} className="mt-4 h-10 px-4 rounded-xl bg-white border border-slate-200 text-sm font-bold text-slate-700">Quitar filtros</button>
            )}
          </div>
        ) : (
          <div key={`s${semanaActual}`} className="animate-lista-in space-y-2.5">
            {listaVisible.slice(0, limiteVisible).map((emp) => {
              const te = turnos[emp.id];
              return (
                <FilaEmpleado
                  key={emp.id}
                  emp={emp}
                  turnosEmp={te}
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
              );
            })}
            {restantes > 0 && (
              <button onClick={() => setLimiteVisible(l => l + 60)}
                className="w-full h-12 mt-1 text-sm font-bold rounded-2xl bg-white border border-slate-200 active:scale-[0.98] transition" style={{ color: COLOR_PRIMARIO }}>
                Mostrar {Math.min(60, restantes)} más · quedan {restantes}
              </button>
            )}
          </div>
        )}
      </main>

      {/* Dock inferior: turno activo, seleccion multiple y acciones */}
      {rolHabilitado && (
        <div className="sticky bottom-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 shadow-[0_-4px_16px_rgba(15,23,42,0.06)] safe-area-bottom">
          {seleccionActiva && (
            <div className="px-3 pt-2.5">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-extrabold text-emerald-700">{seleccionados.size} seleccionado{seleccionados.size !== 1 ? 's' : ''}</span>
                {seleccionados.size < listaVisible.length && (
                  <button onClick={seleccionarTodos} className="h-7 px-2.5 rounded-full bg-emerald-50 text-emerald-700 text-[12px] font-bold">Todos ({listaVisible.length})</button>
                )}
                <button onClick={limpiarSeleccion} className="ml-auto h-7 px-2.5 rounded-full text-slate-500 text-[12px] font-bold active:bg-slate-100">Cancelar</button>
              </div>
              {(
                <div className="flex items-center gap-1.5 mt-2 overflow-x-auto scrollbar-hide">
                  {SEMANA.map(s => {
                    const sel = diasSeleccionadosSemana.includes(s.dow);
                    return (
                      <button key={s.dow} onClick={() => toggleDiaSemana(s.dow)} aria-pressed={sel} aria-label={s.largo}
                        className={`w-9 h-9 rounded-xl text-[12px] font-extrabold flex-shrink-0 border transition active:scale-90 ${sel ? 'bg-emerald-500 text-white border-emerald-500' : 'bg-white text-slate-400 border-slate-200'}`}>{s.ini}</button>
                    );
                  })}
                  <span className="w-px h-6 bg-slate-200 mx-0.5 flex-shrink-0" />
                  {[{ nombre: 'L-V', dias: [1, 2, 3, 4, 5] }, { nombre: 'S-D', dias: [6, 0] }, { nombre: 'Todos', dias: [0, 1, 2, 3, 4, 5, 6] }].map(g => (
                    <button key={g.nombre} onClick={() => seleccionarGrupo(g)} className="px-2.5 h-9 rounded-xl text-[12px] font-bold text-slate-600 bg-slate-100 flex-shrink-0 active:scale-95">{g.nombre}</button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center gap-2 px-3 pt-2.5">
            <button onClick={() => setPaletaAbierta(true)} aria-label="Elegir turno"
              className="flex items-center gap-2 h-12 pl-1.5 pr-2.5 rounded-2xl border border-slate-200 bg-white flex-shrink-0 max-w-[46%] active:scale-95 transition">
              <span className={`w-9 h-9 rounded-xl grid place-items-center font-extrabold flex-shrink-0 ${turnoActivo.length >= 3 ? 'text-[10px]' : 'text-[13px]'}`} style={{ backgroundColor: turnoAct?.color, color: turnoAct?.texto }}>{turnoActivo}</span>
              <span className="min-w-0 text-left">
                <span className="block text-[10px] font-bold uppercase text-slate-400 leading-none">Turno</span>
                <span className="block text-[12px] font-bold text-slate-800 truncate leading-tight mt-0.5">{turnoAct?.nombre || turnoActivo}</span>
              </span>
            </button>
            <div className="flex-1 min-w-0 flex gap-1.5 overflow-x-auto scrollbar-hide py-1">
              {chipsRapidos.map(codigo => {
                const t = TURNO_MAP[codigo];
                if (!t) return null;
                const activo = turnoActivo === codigo;
                return (
                  <button key={codigo} onClick={() => { setTurnoActivo(codigo); vibrar(); }} aria-label={t.nombre} aria-pressed={activo}
                    className={`flex-shrink-0 w-10 h-10 rounded-xl font-extrabold transition active:scale-90 ${codigo.length >= 3 ? 'text-[9px]' : 'text-[12px]'} ${activo ? 'ring-2 ring-inset ring-slate-900/70' : ''}`}
                    style={{ backgroundColor: t.color, color: t.texto }}>{codigo}</button>
                );
              })}
              <button onClick={() => setPaletaAbierta(true)} className="flex-shrink-0 w-10 h-10 rounded-xl border border-dashed border-slate-300 text-slate-500 grid place-items-center active:scale-90" aria-label="Ver todos los turnos"><LayoutGrid className="w-4 h-4" /></button>
            </div>
          </div>

          <div className="px-3 pt-2 pb-2.5 flex gap-2">
            {seleccionActiva ? (
              <>
                <button onClick={limpiarTurnosSeleccionados} className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 grid place-items-center flex-shrink-0 active:scale-95" aria-label="Borrar turnos del mes" title="Borrar todos los turnos del mes"><Trash2 className="w-5 h-5" /></button>
                {(
                  <button onClick={() => setModoPatron(true)} className="h-12 px-3.5 rounded-2xl bg-slate-100 text-slate-700 text-[13px] font-bold flex items-center gap-1.5 flex-shrink-0 active:scale-95"><Repeat className="w-4 h-4" />Patrón</button>
                )}
                <button onClick={aplicarTurnoSeleccion} disabled={!diasAfectados.length}
                  className="flex-1 h-12 rounded-2xl text-white text-[14px] font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-40" style={{ backgroundColor: COLOR_PRIMARIO }}>
                  <CheckCircle2 className="w-5 h-5" /> Aplicar {turnoActivo} · {diasAfectados.length} día{diasAfectados.length !== 1 ? 's' : ''}
                </button>
              </>
            ) : (
              <>
                <button onClick={() => setModalDescansoAbierto(true)}
                  className="flex-1 h-12 rounded-2xl bg-sky-50 text-sky-700 text-[13px] font-bold flex items-center justify-center gap-1.5 active:scale-95 transition">
                  <Stethoscope className="w-4 h-4" /> Descanso
                </button>
                {/* Admin: valida solicitudes (bandeja). Los demas: solicitan. */}
                <button onClick={() => { setVistaInicialSolicitud(esAdmin ? 'lista' : 'registro'); setModalSolicitudAbierto(true); }}
                  className="relative flex-1 h-12 rounded-2xl bg-slate-100 text-slate-700 text-[13px] font-bold flex items-center justify-center gap-1.5 active:scale-95 transition">
                  {esAdmin ? <><Inbox className="w-4 h-4" /> Solicitudes</> : <><ArrowRightLeft className="w-4 h-4" /> Cambio</>}
                  {esAdmin && pendingSolicitudesCount > 0 && (
                    <span className="absolute -top-1.5 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-rose-500 text-white text-[11px] font-bold grid place-items-center">{pendingSolicitudesCount > 99 ? '99+' : pendingSolicitudesCount}</span>
                  )}
                </button>
                {/* El admin guarda en tiempo real (estado en la cabecera); solo el jefe finaliza su area. */}
                {!esAdmin && (
                  <button onClick={handleGuardar} disabled={guardando}
                    className="flex-1 h-12 rounded-2xl text-white text-[13px] font-bold disabled:opacity-50 flex items-center justify-center gap-1.5 active:scale-95 transition"
                    style={{ backgroundColor: COLOR_PRIMARIO }}>
                    {guardando
                      ? <><Loader2 className="w-4 h-4 animate-spin" /> Finalizando</>
                      : <><Save className="w-4 h-4" /> Finalizar</>}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {!rolHabilitado && !esVisualizador && (
        <div className="sticky bottom-0 z-30 bg-slate-900 text-white px-4 py-3 safe-area-bottom flex items-center gap-2 text-[13px] font-semibold">
          <Lock className="w-4 h-4 flex-shrink-0" /> Rol cerrado: solo lectura. Para cambios, use una solicitud.
          <button onClick={() => { setVistaInicialSolicitud('registro'); setModalSolicitudAbierto(true); }} className="ml-auto h-9 px-3 rounded-xl bg-white text-slate-900 font-bold flex-shrink-0">Solicitar</button>
        </div>
      )}

      {hojasComunes}

      <PaletaTurnos abierto={paletaAbierta} onClose={() => setPaletaAbierta(false)} turnoActivo={turnoActivo} onElegir={(c) => { setTurnoActivo(c); vibrar(); }} />

      <HojaInferior abierto={modoPatron} onClose={() => setModoPatron(false)} titulo="Patrón rotativo" subtitulo={`Se repite sobre ${diasAfectados.length} día(s) · ${seleccionados.size} persona(s)`} z="z-[250]">
        <div className="px-5 pb-6">
          <div className="flex gap-2 flex-wrap mb-4">
            {patronRotativo.map((codigo, i) => {
              const t = TURNO_MAP[codigo];
              return (
                <div key={i} className="relative">
                  <select value={codigo} onChange={(e) => setPatronRotativo(prev => prev.map((c, idx) => idx === i ? e.target.value : c))}
                    className="h-12 pl-3 pr-2 rounded-xl text-[13px] font-extrabold border border-slate-200 focus:outline-none" style={{ color: t?.texto, backgroundColor: t?.color }}
                    aria-label={`Paso ${i + 1} del patron`}>
                    {todosLosTurnos.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                  {patronRotativo.length > 1 && (
                    <button onClick={() => setPatronRotativo(prev => prev.filter((_, idx) => idx !== i))} className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-slate-700 text-white grid place-items-center" aria-label="Quitar paso"><X className="w-3 h-3" /></button>
                  )}
                </div>
              );
            })}
            {patronRotativo.length < 7 && (
              <button onClick={() => setPatronRotativo(prev => [...prev, 'M'])} className="h-12 px-4 rounded-xl text-sm font-bold text-slate-500 border border-dashed border-slate-300 active:scale-95">+ Paso</button>
            )}
          </div>
          <button onClick={aplicarPatronRotativo} disabled={diasAfectados.length === 0 || seleccionados.size === 0}
            className="w-full h-12 text-white rounded-2xl text-[15px] font-bold disabled:opacity-50 flex items-center justify-center gap-2 active:scale-[0.98]" style={{ backgroundColor: COLOR_PRIMARIO }}>
            <CheckCircle2 className="w-5 h-5" /> Aplicar patrón
          </button>
        </div>
      </HojaInferior>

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