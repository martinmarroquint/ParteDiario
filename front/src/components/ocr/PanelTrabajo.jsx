// src/components/ocr/PanelTrabajo.jsx
// VERSION COMPLETA - CON CAMBIO DE CONTRASEÑA Y TODOS LOS ROLES
// ADMIN, JEFE (Área/Departamento/División), USUARIO BASE

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { 
  X, AlertTriangle, Loader2, RefreshCw, CheckCircle2, XCircle, User,
  Eye, Printer, LogOut, Shield, Undo2, History,
  Search, Zap, Trash2, Copy, Repeat, ChevronUp, Plus, Minus, SaveIcon, 
  Play, ChevronLeft, ChevronRight, UserPlus, Building2, GraduationCap,
  EyeOff
} from 'lucide-react';
import { 
  TURNO_MAP, NOMBRE_A_CODIGO, HOJA_CAMBIOS, COLOR_PRIMARIO, MESES, 
  DEFAULT_GOOGLE_CONFIG, postToAppsScript, readSheet, getSheetMetadata, 
  ordenarPersonalPorGrado, esPersonalCivil, soloHojasMes,
  hojaInicialParaArea, guardarHojaPreferida, hojaDelMesActual,
  nombreHoja, mesDeHoja, anioDeHoja, valorACodigo, codigoATexto
} from './constantes';
import Encabezado from './Encabezado';
import TablaRol from './TablaRol';
import VistaUsuario from './VistaUsuario';
import ModalCambioTurno from './ModalCambioTurno';
import ModalDescansoMedico from './ModalDescansoMedico';
import ModalRegistroVacaciones from './ModalRegistroVacaciones';
import ModalHistorial from './ModalHistorial';
import ImpresionRol from './ImpresionRol';
import PanelControlAdmin from './PanelControlAdmin';
import ModalVistaPrevia from './ModalVistaPrevia';
import ModalSolicitudCambioTurno from './ModalSolicitudCambioTurno';
import ModalCambiarPassword from './auth/ModalCambiarPassword';
import FranjaGuardiaWeb from './FranjaGuardiaWeb';
import ModalFrancosInvalidos from './ModalFrancosInvalidos';
import { useFrancosInvalidos, useFrancosStats } from './hooks/useFrancosInvalidos';
import apiClient from './services/apiClient';
import { descansosService } from './services/descansosService';
import { colaGuardado } from './services/colaGuardado';
import { escucharCambios } from './services/tiempoReal';

const STORAGE_ESTADOS = 'ocr_estados_areas';
const STORAGE_RESPALDO_LOCAL = 'ocr_respaldo_local';
const STORAGE_SESION = 'ocr_sesion_activa';
const MAX_HISTORIAL_DESHACER = 50;

const columnaLetra = (numero) => {
  let letra = ''; let n = numero;
  while (n >= 0) { letra = String.fromCharCode(65 + (n % 26)) + letra; n = Math.floor(n / 26) - 1; }
  return letra;
};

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


const sesionGuardada = (() => {
  try { const saved = sessionStorage.getItem(STORAGE_SESION); return saved ? JSON.parse(saved) : null; } catch { return null; }
})();

const guardarSesion = (mes, anio) => {
  try { 
    const s = JSON.parse(sessionStorage.getItem(STORAGE_SESION) || '{}'); 
    s.mes = mes; s.anio = anio; 
    sessionStorage.setItem(STORAGE_SESION, JSON.stringify(s)); 
  } catch { /* almacenamiento no disponible */ }
};

/** true si la fila del rol corresponde al propio usuario (por DNI o, si no, por nombre). */
const esFilaPropia = (persona, usuario) => {
  if (!persona || !usuario) return false;
  const dni = String(usuario.dni || '').trim();
  if (dni && String(persona.dni || '').trim() === dni) return true;
  const nombre = String(usuario.nombre || '').trim().toLowerCase();
  return !!nombre && String(persona.nombre || '').trim().toLowerCase() === nombre;
};

/** Deduplica áreas ignorando mayúsculas y espacios repetidos. */
const areasUnicas = (arr) => {
  const vistos = new Set();
  const salida = [];
  (arr || []).forEach(a => {
    const limpio = String(a || '').trim().replace(/\s+/g, ' ');
    if (!limpio) return;
    const clave = limpio.toUpperCase();
    if (vistos.has(clave)) return;
    vistos.add(clave);
    salida.push(limpio);
  });
  return salida;
};

const PanelTrabajo = ({ 
  areaAsignada, 
  responsable, 
  esAdmin, 
  esVisualizador: esVisualizadorProp = false,
  onSalir, 
  todasLasAreas, 
  medicos = [], 
  onAbrirCambiosTurno,
  onAbrirAdminUsuarios = null,
  onAbrirMesaPartes = null,
  onRestartTour = null,
  esTramite = false,
  esJefe = false,
  esUsuario = false,
  user = null,
  pendingSolicitudesCount = 0,
  pendingMesaPartesCount = 0
}) => {
  // Rol efectivo: si el usuario tiene SOLO el rol 6, es visualizador aunque el
  // flag de sesion haya quedado desactualizado. Evita que un cache viejo le
  // muestre la vista completa o le oculte el selector de mes.
  const esVisualizador = esVisualizadorProp || (
    Array.isArray(user?.roles) &&
    user.roles.includes(6) &&
    !user.roles.some(r => r !== 6)
  );
  const [config, setConfig] = useState(DEFAULT_GOOGLE_CONFIG);
  const [hojasDisponibles, setHojasDisponibles] = useState([]);
  const [hojaSeleccionada, setHojaSeleccionada] = useState(config.sheetName || hojaDelMesActual());

  // Mes y anio salen SIEMPRE de la pestana ("ENERO 2027" -> 1 / 2027).
  const [mesSeleccionado, setMesSeleccionado] = useState(() => mesDeHoja(config.sheetName || hojaDelMesActual()));

  const [anioSeleccionado, setAnioSeleccionado] = useState(() => anioDeHoja(config.sheetName || hojaDelMesActual()));
  const [personal, setPersonal] = useState([]);
  const [todoElPersonal, setTodoElPersonal] = useState([]);
  const [turnos, setTurnos] = useState({});
  // Texto crudo de cada celda (para verificar solicitudes de cambio).
  const [turnosTexto, setTurnosTexto] = useState({});
  const [turnosBackup, setTurnosBackup] = useState({});
  const [cargando, setCargando] = useState(false);
  const [errorCarga, setErrorCarga] = useState(null);
  const [appsScriptError, setAppsScriptError] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [seleccionados, setSeleccionados] = useState(new Set());
  const [turnoActivo, setTurnoActivo] = useState('M');
  const [diasSeleccionadosSemana, setDiasSeleccionadosSemana] = useState([1, 2, 3, 4, 5]);
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState(null);
  const [cambiosArea, setCambiosArea] = useState({});
  const [historialDeshacer, setHistorialDeshacer] = useState([]);
  const [celdasModificadas, setCeldasModificadas] = useState(() => {
    try {
      const key = `ocr_celdas_modificadas_${hojaSeleccionada || hojaDelMesActual()}`;
      const raw = localStorage.getItem(key);
      if (raw) {
        const arr = JSON.parse(raw);
        return new Map(arr);
      }
    } catch { void 0; }
    return new Map();
  });
  // Persistir celdas modificadas en localStorage (solo local, rápido)
  useEffect(() => {
    try {
      const key = `ocr_celdas_modificadas_${hojaSeleccionada || hojaDelMesActual()}`;
      if (celdasModificadas.size > 0) {
        localStorage.setItem(key, JSON.stringify([...celdasModificadas]));
      } else {
        localStorage.removeItem(key);
      }
    } catch { void 0; }
  }, [celdasModificadas, hojaSeleccionada]);

  const [mostrarVistaPrevia, setMostrarVistaPrevia] = useState(false);
  const [areaSeleccionadaJefe, setAreaSeleccionadaJefe] = useState(areaAsignada);
  const [areaSeleccionadaAdmin, setAreaSeleccionadaAdmin] = useState('TODAS');
  // Vista separada: 'area' (documento del area) vs 'propia' (solo mi horario).
  const [vistaPropia, setVistaPropia] = useState(false);
  const [rolGuardado, setRolGuardado] = useState(false);
  const [mostrarCambiarPassword, setMostrarCambiarPassword] = useState(false);

  // ============================================================
  // AREA EFECTIVA — fuente unica del area activa segun rol
  // (admin usa su selector, jefe usa el selector del header,
  //  usuario usa su area asignada)
  // ============================================================
  const areaEfectiva = useMemo(() => {
    if (esAdmin || esVisualizador) return areaSeleccionadaAdmin;
    if (esJefe) return areaSeleccionadaJefe || areaAsignada;
    return areaAsignada;
  }, [esAdmin, esVisualizador, esJefe, areaSeleccionadaAdmin, areaSeleccionadaJefe, areaAsignada]);

  // Un visualizador con areas asignadas no debe quedar en 'TODAS'.
  useEffect(() => {
    if (!esVisualizador) return;
    const asignadas = (user?.areas || []).filter(Boolean);
    if (asignadas.length && (areaSeleccionadaAdmin === 'TODAS' || !asignadas.includes(areaSeleccionadaAdmin))) {
      setAreaSeleccionadaAdmin(asignadas[0]);
    }
  }, [esVisualizador, user, areaSeleccionadaAdmin]);

  const [rolHabilitado, setRolHabilitado] = useState(() => {
    if (esAdmin) return true;
    try { const g = localStorage.getItem(`${STORAGE_ESTADOS}_${config.sheetName || hojaDelMesActual()}`); if (g) { const e = JSON.parse(g); if (e[areaAsignada] === true) return false; } } catch { /* sin estado guardado */ }
    return true;
  });

  const [modalCambioAbierto, setModalCambioAbierto] = useState(false);
  const [modalDescansoAbierto, setModalDescansoAbierto] = useState(false);
  const [modalVacacionesAbierto, setModalVacacionesAbierto] = useState(false);
  const [modalSolicitudAbierto, setModalSolicitudAbierto] = useState(false);
  // 'lista' = bandeja/mis solicitudes; 'registro' = formulario de nuevo cambio.
  const [vistaInicialSolicitud, setVistaInicialSolicitud] = useState('lista');
  const [trabajadorSeleccionado, setTrabajadorSeleccionado] = useState(null);
  const [historialCambios, setHistorialCambios] = useState([]);
  const [modalHistorialAbierto, setModalHistorialAbierto] = useState(false);
  const [mostrarImpresion, setMostrarImpresion] = useState(false);
  const [mostrarPanelAdmin, setMostrarPanelAdmin] = useState(false);
  const [areaDestino, setAreaDestino] = useState('');
  const [mostrarAgregarPersonal, setMostrarAgregarPersonal] = useState(false);
  const [personalAAgregar, setPersonalAAgregar] = useState('');
  const [busquedaPersonalAgregar, setBusquedaPersonalAgregar] = useState('');
  const [mostrarModalFrancos, setMostrarModalFrancos] = useState(false);
  const [francosDescartados, setFrancosDescartados] = useState(() => {
    try {
      const key = `ocr_francos_descartados_${mesSeleccionado}_${anioSeleccionado}`;
      return sessionStorage.getItem(key) === 'true';
    } catch { return false; }
  });

  const [toast, setToast] = useState(null);

  const mensajeTimeoutRef = useRef(null);
  const toastTimeoutRef = useRef(null);
  const cargadoRef = useRef(false);
  const cargandoRef = useRef(false); // Prevent concurrent loads
  const cargarHojasUnavezRef = useRef(false);
  const hojaActualRef = useRef(hojaSeleccionada);
  const agregandoRef = useRef(false);
  const cargarDatosRef = useRef(null); // Ref to hold latest cargarDatosIniciales

  useEffect(() => {
    hojaActualRef.current = hojaSeleccionada;
  }, [hojaSeleccionada]);

  const fechaActual = useMemo(() => new Date(), []);
  const mesActual = useMemo(() => fechaActual.getMonth() + 1, [fechaActual]);
  const anioActual = useMemo(() => fechaActual.getFullYear(), [fechaActual]);
  const nombreMesActual = useMemo(() => MESES[mesActual - 1].toUpperCase(), [mesActual]);
  const diaActual = useMemo(() => fechaActual.getDate(), [fechaActual]);

  const totalDiasMes = useMemo(() => new Date(anioSeleccionado, mesSeleccionado, 0).getDate(), [mesSeleccionado, anioSeleccionado]);
  const DIAS = useMemo(() => Array.from({ length: totalDiasMes }, (_, i) => i + 1), [totalDiasMes]);

  const diasDelMes = useMemo(() => {
    const dias = [];
    for (let d = 1; d <= totalDiasMes; d++) {
      const fecha = new Date(anioSeleccionado, mesSeleccionado - 1, d);
      dias.push({ diaNum: d, diaSemana: fecha.getDay(), esSeleccionado: diasSeleccionadosSemana.includes(fecha.getDay()) });
    }
    return dias;
  }, [totalDiasMes, anioSeleccionado, mesSeleccionado, diasSeleccionadosSemana]);

  const diasAfectados = useMemo(() => diasDelMes.filter(d => d.esSeleccionado).map(d => d.diaNum), [diasDelMes]);
  
  // Áreas disponibles para el selector (según rol)
  const areasDisponiblesSelector = useMemo(() => {
    if (esAdmin) {
      return todasLasAreas;
    } else if (esVisualizador) {
      const asignadas = (user?.areas || []).filter(Boolean);
      return asignadas.length ? todasLasAreas.filter(a => asignadas.includes(a)) : todasLasAreas;
    } else if (esJefe && user) {
      return areasUnicas(user.areas || []);
    } else if (esUsuario) {
      return user?.area ? [user.area] : [];
    }
    return [];
  }, [esAdmin, esVisualizador, esJefe, esUsuario, todasLasAreas, user]);

  // Opciones del selector de area grande (admin / visualizador).
  const areasSelectorAdmin = useMemo(() => {
    const base = areasUnicas(todasLasAreas.filter(a => a !== 'TODAS' && a !== 'SIN_SERVICIO'));
    if (esVisualizador) {
      const asignadas = areasUnicas((user?.areas || []).filter(Boolean));
      if (asignadas.length) {
        const filtradas = base.filter(a => asignadas.includes(a));
        return filtradas.length ? filtradas : asignadas;
      }
    }
    return ['TODAS', ...base];
  }, [todasLasAreas, esVisualizador, user]);

  // Personal filtrado según rol y área seleccionada
  const personalFiltradoPorRol = useMemo(() => {
    if (esAdmin) {
      // Admin: si areaSeleccionadaAdmin es 'TODAS' o null, mostrar todo
      if (!areaSeleccionadaAdmin || areaSeleccionadaAdmin === 'TODAS') {
        return personal;
      }
      return personal.filter(p => p.area === areaSeleccionadaAdmin);
    } else if (esVisualizador) {
      if (vistaPropia) return personal.filter(p => esFilaPropia(p, user));
      // Lector: ve sus areas asignadas; sin areas asignadas ve todo.
      if (!areaSeleccionadaAdmin || areaSeleccionadaAdmin === 'TODAS') {
        const asignadas = (user?.areas || []).filter(Boolean);
        if (!asignadas.length) return personal;
        const set = new Set(asignadas.map(a => a.trim().toUpperCase()));
        return personal.filter(p => set.has((p.area || '').trim().toUpperCase()));
      }
      return personal.filter(p => p.area === areaSeleccionadaAdmin);
    } else if (esJefe) {
      if (vistaPropia) return personal.filter(p => esFilaPropia(p, user));
      const areaActual = areaSeleccionadaJefe || areaAsignada;
      return personal.filter(p => p.area === areaActual);
    } else if (esUsuario) {
      // Filtrar por nombre (consistente entre USUARIOS_OCR y PERSONAL)
      const nombreUser = (user?.nombre || '').toLowerCase().trim();
      return personal.filter(p => (p.nombre || '').toLowerCase().trim() === nombreUser);
    }
    return personal;
  }, [esAdmin, esVisualizador, esJefe, esUsuario, personal, areaSeleccionadaAdmin, areaSeleccionadaJefe, areaAsignada, user, vistaPropia]);

  const personalFiltrado = useMemo(() => {
    // Si no hay busqueda, devolver directamente (ya esta ordenado)
    if (!busqueda.trim()) return personalFiltradoPorRol;
    
    // Solo filtrar cuando hay busqueda
    const t = busqueda.toLowerCase();
    return personalFiltradoPorRol.filter(p => 
      p.nombre?.toLowerCase().includes(t) || 
      p.dni?.includes(t) || 
      p.grado?.toLowerCase().includes(t) || 
      p.area?.toLowerCase().includes(t)
    );
  }, [personalFiltradoPorRol, busqueda]);

  // NOTA: personalOrdenado eliminado - era codigo muerto (nunca se usaba)
  
  const personalDisponible = useMemo(() => {
    if (!esAdmin && !esJefe) return [];
    const areaActual = esJefe ? (areaSeleccionadaJefe || areaAsignada) : areaAsignada;
    const filtrado = todoElPersonal.filter(p => p.area !== areaActual);
    return ordenarPersonalPorGrado(filtrado);
  }, [todoElPersonal, areaAsignada, esAdmin, esJefe, areaSeleccionadaJefe]);

  // Usar hook compartido para francos invalidos
  const personalAValidar = esAdmin ? personal : personalFiltradoPorRol;
  const francosInvalidos = useFrancosInvalidos(personalAValidar, turnos, DIAS.length, esPersonalCivil);
  const { totalFrancosInvalidos, totalInfraccionesFrancos, idsConFrancosInvalidos } = useFrancosStats(francosInvalidos);

  // Permisos según rol — solo se puede editar si el rol está habilitado (abierto)
  // El visualizador ve todo pero NUNCA escribe.
  const puedeEditar = rolHabilitado && (esAdmin || esJefe) && !esVisualizador;
  const puedeAgregarPersonal = (esAdmin || esJefe) && !esVisualizador;
  const puedeAdministrarUsuarios = esAdmin && !esVisualizador;
  const puedePanelControl = esAdmin && !esVisualizador;
  const puedeImprimir = esJefe || esAdmin || esVisualizador;
  const puedeGuardar = (esAdmin || esJefe) && !esVisualizador;
  const puedeRecargar = esAdmin || esJefe || esVisualizador;
  const puedeBandeja = true;
  // Solicitar un cambio no modifica el rol: lo aprueban los jefes.
  // El admin cambia el rol directamente; el lector solo consulta.
  const puedeSolicitarCambio = !esAdmin && !esVisualizador;
  const puedeDescansoMedico = true;
  const puedeVacaciones = (esAdmin || esJefe) && !esVisualizador;

  // El visualizador siempre ve el rol como "abierto" (solo consulta): asi
  // tiene el buscador y las celdas sin candado, pero no puede escribir nada.
  const rolHabilitadoVista = esVisualizador ? true : rolHabilitado;

  const mostrarMensajeTemporal = useCallback((tipo, texto, duracion = 5000) => {
    if (mensajeTimeoutRef.current) clearTimeout(mensajeTimeoutRef.current);
    setMensaje({ tipo, texto });
    mensajeTimeoutRef.current = setTimeout(() => setMensaje(null), duracion);
  }, []);

  const mostrarToast = useCallback((data) => {
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    setToast(data);
    toastTimeoutRef.current = setTimeout(() => setToast(null), 4000);
  }, []);

  const descartarFrancos = useCallback(() => {
    setFrancosDescartados(true);
    try {
      const key = `ocr_francos_descartados_${mesSeleccionado}_${anioSeleccionado}`;
      sessionStorage.setItem(key, 'true');
    } catch { /* ignore */ }
  }, [mesSeleccionado, anioSeleccionado]);

  const irAFilaEmpleado = useCallback((empId) => {
    setMostrarModalFrancos(false);
    const fila = document.querySelector(`tr[data-empleado-id="${empId}"]`);
    if (fila) {
      fila.scrollIntoView({ behavior: 'smooth', block: 'center' });
      fila.classList.add('ring-2', 'ring-red-400');
      setTimeout(() => fila.classList.remove('ring-2', 'ring-red-400'), 2000);
    }
  }, []);

  const actualizarEstadoArea = useCallback((area, bloqueado) => {
    try { 
      const key = `${STORAGE_ESTADOS}_${hojaSeleccionada}`;
      const g = localStorage.getItem(key); 
      const e = g ? JSON.parse(g) : {}; 
      e[area] = bloqueado; 
      localStorage.setItem(key, JSON.stringify(e)); 
    } catch { /* almacenamiento no disponible */ }
  }, [hojaSeleccionada]);

  const guardarRespaldoLocal = useCallback(() => {
    try { 
      localStorage.setItem(`${STORAGE_RESPALDO_LOCAL}_${areaEfectiva}`, JSON.stringify({ 
        turnos, cambiosArea, timestamp: Date.now(), area: areaEfectiva, hoja: hojaSeleccionada 
      })); 
    } catch { /* almacenamiento no disponible */ }
  }, [turnos, cambiosArea, areaEfectiva, hojaSeleccionada]);

  const verificarAreaFinalizadaEnSheets = useCallback(async () => {
    if (esAdmin) return false;
    try { 
      const filas = await readSheet('ESTADOS', 'A:C');
      for (const fila of filas) { 
        if (fila[0] === hojaSeleccionada && fila[1] === areaEfectiva && fila[2] === 'FINALIZADO') return true; 
      } 
      return false; 
    } catch { 
      return false; 
    }
  }, [areaEfectiva, esAdmin, hojaSeleccionada]);

  const marcarAreaComoFinalizada = useCallback(async () => { 
    if (!config.appsScriptUrl) return; 
    try { 
      await postToAppsScript(config.appsScriptUrl, { accion: 'marcarFinalizado', mes: hojaSeleccionada, area: areaEfectiva });
      setRolGuardado(true);
    } catch (e) { console.error('Error al marcar area:', e); } 
  }, [config.appsScriptUrl, areaEfectiva, hojaSeleccionada]);
  
  const desmarcarArea = useCallback(async () => { 
    if (!config.appsScriptUrl) return; 
    try { 
      await postToAppsScript(config.appsScriptUrl, { accion: 'desmarcarFinalizado', mes: hojaSeleccionada, area: areaEfectiva });
      setRolGuardado(false);
    } catch (e) { console.error('Error al desmarcar area:', e); } 
  }, [config.appsScriptUrl, areaEfectiva, hojaSeleccionada]);

  const hojaAMes = useCallback((hoja) => mesDeHoja(hoja), []);

  const cargarHojas = useCallback(async () => { 
    try { 
      const h = await getSheetMetadata();
      const hMeses = soloHojasMes(h);
      setHojasDisponibles(hMeses); 

      // Apps Script health check eliminado — el backend maneja las escrituras
      setAppsScriptError('');

      // Solo guardar la lista de hojas disponibles, NO cambiar la hoja seleccionada.
      // La hoja siempre inicia en el mes actual (hojaDelMesActual).
    } catch (e) { console.error('Error al cargar hojas:', e); } 
  }, []);

  const cargarDatosIniciales = useCallback(async () => {
    if (!hojaSeleccionada) return;
    if (cargadoRef.current || cargandoRef.current) return;
    
    cargandoRef.current = true;
    setCargando(true); 
    setErrorCarga(null);
    try {
      const rows = await readSheet(hojaSeleccionada, 'A:AJ');
      if (rows.length < 2) { 
        setPersonal([]); setTodoElPersonal([]); setTurnos({}); setTurnosTexto({}); setTurnosBackup({}); setCambiosArea({}); 
        cargadoRef.current = true; return; 
      }
      
      const todos = [], tObj = {}, cObj = {}, txObj = {};
      for (let i = 1; i < rows.length; i++) {
        const cols = rows[i]; 
        if (!cols || cols.length < 3) continue;
        const af = (cols[3] || '').trim();
        const emp = { id: i, fila: i + 1, dni: (cols[0]||'').trim(), grado: (cols[1]||'').trim(), nombre: (cols[2]||'').trim(), area: af, areaOriginal: af };
        todos.push(emp);
        const te = {}, tx = {};
        for (let d = 0; d < totalDiasMes; d++) {
          te[d+1] = valorACodigo(cols[5+d]);
          tx[d+1] = String(cols[5+d] || '').trim();
        }
        tObj[i] = te; txObj[i] = tx; cObj[i] = af;
      }

      // Cambios de este equipo aun no confirmados por el servidor (p.ej. se
      // recargo sin conexion): se muestran con su valor pendiente.
      for (const p of colaGuardado.pendientesDeHoja(hojaSeleccionada)) {
        const id = p.fila - 1;
        if (tObj[id]) tObj[id] = { ...tObj[id], [p.dia]: valorACodigo(p.valor) };
      }

      const bloqueadoPorBoton = await verificarAreaFinalizadaEnSheets();
      if (esAdmin) { setRolHabilitado(true); }
      else { setRolHabilitado(!bloqueadoPorBoton); actualizarEstadoArea(areaEfectiva, bloqueadoPorBoton); }
      
      setTodoElPersonal(todos); 
      
      let personalInicial = todos;
      if (esUsuario && user) {
        // Filtrar por nombre (consistente entre USUARIOS_OCR y PERSONAL)
        const nombreUser = (user.nombre || '').toLowerCase().trim();
        personalInicial = todos.filter(p => (p.nombre || '').toLowerCase().trim() === nombreUser);
      } else if (esJefe) {
        const areaActual = areaSeleccionadaJefe || areaAsignada;
        personalInicial = todos.filter(p => p.area === areaActual || esFilaPropia(p, user));
      }
      
      setPersonal(ordenarPersonalPorGrado(personalInicial)); 
      setTurnos(tObj); setTurnosTexto(txObj); setTurnosBackup(JSON.parse(JSON.stringify(tObj))); setCambiosArea(cObj); 
      
      // Cargar celdas modificadas desde backend proxy (cross-device)
      try {
        const rowsMod = await readSheet('CELDA_MODIFICADA', 'A:H');
        const mapaMod = new Map();
        for (let m = 1; m < rowsMod.length; m++) {
          const row = rowsMod[m];
          if (String(row[0] || '') !== hojaSeleccionada) continue;
          const fila = parseInt(row[1]);
            const dia = parseInt(row[2]);
            if (!fila || !dia) continue;
            // emp.id = i, emp.fila = i + 1, so emp.id = fila - 1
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
      } catch { void 0; }
      
      const estadoGuardado = localStorage.getItem(`${STORAGE_ESTADOS}_${hojaSeleccionada}`);
      if (estadoGuardado) {
        const e = JSON.parse(estadoGuardado);
        // Usar SIEMPRE el area efectiva (la seleccionada ahora): si un jefe
        // maneja varias jefaturas, el estado de bloqueo debe corresponder al
        // area que se esta viendo, no al area asignada al iniciar la sesion.
        setRolGuardado(e[areaEfectiva] === true);
      }
      
      cargadoRef.current = true;
    } catch (e) { console.error('Error al cargar datos:', e); setErrorCarga(e.message); } 
    finally { cargandoRef.current = false; setCargando(false); }
  }, [config.sheetId, config.apiKey, hojaSeleccionada, totalDiasMes, areaEfectiva, esAdmin, verificarAreaFinalizadaEnSheets, actualizarEstadoArea, esJefe, esUsuario, user]);

  // Guardar referencia a cargarDatosIniciales para uso en otros handlers
  useEffect(() => {
    cargarDatosRef.current = cargarDatosIniciales;
  }, [cargarDatosIniciales]);

  useEffect(() => {
    if (cargarHojasUnavezRef.current) return;
    cargarHojasUnavezRef.current = true;
    cargarHojas();
  }, [cargarHojas]);

  // Initial load: only fires when hojaSeleccionada first becomes available
  useEffect(() => {
    if (hojaSeleccionada && config.sheetId && !cargadoRef.current && !cargandoRef.current) {
      cargarDatosIniciales();
    }
  }, [hojaSeleccionada, config.sheetId, cargarDatosIniciales]);

  // ============================================================
  // REFRESCO EN TIEMPO REAL
  // Long-poll contra /sheets/estado-cambios (ver services/tiempoReal): en
  // cuanto alguien escribe en el rol se relee la hoja del mes y se aplican
  // las celdas que otros modificaron, SIN pisar lo que este equipo tiene en
  // la cola de guardado. Si cambio la estructura (alta de personal, filas
  // movidas, traslados) se recarga completo.
  // ============================================================
  const turnosRef = useRef(turnos);
  const turnosBackupRef = useRef(turnosBackup);
  const todoElPersonalRef = useRef(todoElPersonal);
  useEffect(() => { turnosRef.current = turnos; }, [turnos]);
  useEffect(() => { turnosBackupRef.current = turnosBackup; }, [turnosBackup]);
  useEffect(() => { todoElPersonalRef.current = todoElPersonal; }, [todoElPersonal]);

  const aplicarDelta = useCallback(async () => {
    if (!hojaSeleccionada || !cargadoRef.current || cargandoRef.current) return;
    try {
      const inicioLectura = Date.now();
      const rows = await readSheet(hojaSeleccionada, 'A:AJ');
      if (cargandoRef.current || !cargadoRef.current) return;
      const todos = todoElPersonalRef.current;

      // Cambio de estructura -> recarga completa (lo pendiente sigue en la cola).
      const filasConNombre = rows.slice(1).filter(c => c && c.length >= 3).length;
      const estructuraCambio = filasConNombre !== todos.length || todos.some(emp => {
        const c = rows[emp.id] || [];
        return (c[0] || '').trim() !== emp.dni || (c[2] || '').trim() !== emp.nombre
          || (c[3] || '').trim() !== emp.areaOriginal;
      });
      if (estructuraCambio) {
        cargadoRef.current = false;
        cargarDatosRef.current && cargarDatosRef.current();
        return;
      }

      // Se aplica el valor remoto en toda celda que este equipo no tenga en
      // la cola de guardado (pendiente, en vuelo o recien confirmada despues
      // de iniciar esta lectura). Asi se ve al instante lo de otros usuarios
      // y nunca se pisa lo que uno esta editando.
      const actual = turnosRef.current;
      let nuevosTurnos = null;
      const nuevosTextos = {};
      let textosCambio = false;
      for (const emp of todos) {
        const c = rows[emp.id] || [];
        const tx = {};
        for (let d = 1; d <= totalDiasMes; d++) {
          tx[d] = String(c[4 + d] || '').trim();
          const remoto = valorACodigo(c[4 + d]);
          if ((actual[emp.id]?.[d] || '') === remoto) continue;
          if (colaGuardado.protegida(hojaSeleccionada, emp.fila, d, inicioLectura)) continue;
          if (!nuevosTurnos) nuevosTurnos = { ...actual };
          nuevosTurnos[emp.id] = { ...nuevosTurnos[emp.id], [d]: remoto };
        }
        nuevosTextos[emp.id] = tx;
        textosCambio = true;
      }
      if (nuevosTurnos) {
        turnosRef.current = nuevosTurnos;
        setTurnos(nuevosTurnos);
        setTurnosBackup(nuevosTurnos);
      }
      if (textosCambio) setTurnosTexto(nuevosTextos);

      // Marcas de celdas modificadas (punto verde) de esta pestana.
      try {
        const rowsMod = await readSheet('CELDA_MODIFICADA', 'A:H');
        const mapa = new Map();
        for (let m = 1; m < rowsMod.length; m++) {
          const row = rowsMod[m];
          if (String(row[0] || '') !== hojaSeleccionada) continue;
          const fila = parseInt(row[1]), dia = parseInt(row[2]);
          if (!fila || !dia) continue;
          mapa.set(`${fila - 1}-${dia}`, {
            valorAnterior: String(row[3] || '').trim(), valorNuevo: String(row[4] || '').trim(),
            responsable: String(row[5] || ''), fecha: row[6] || '', tipo: String(row[7] || 'directo')
          });
        }
        setCeldasModificadas(mapa);
      } catch { /* marcas opcionales */ }
    } catch {
      // Silencioso: el siguiente aviso de cambio reintenta.
    }
  }, [hojaSeleccionada, totalDiasMes]);

  // Tiempo real: long-poll (el servidor avisa en cuanto alguien escribe).
  useEffect(() => {
    if (!hojaSeleccionada) return undefined;
    return escucharCambios(hojaSeleccionada, aplicarDelta);
  }, [aplicarDelta, hojaSeleccionada]);

  // Un cambio rechazado definitivamente por el servidor: avisar y releer.
  useEffect(() => colaGuardado.alFallar((celdas, motivo) => {
    if (!celdas.some(c => c.hoja === hojaSeleccionada)) return;
    mostrarMensajeTemporal('error', `${celdas.length} cambio(s) NO se guardaron: ${motivo}`, 8000);
    cargadoRef.current = false;
    cargarDatosRef.current && cargarDatosRef.current();
  }), [hojaSeleccionada, mostrarMensajeTemporal]);

  // Sync mes/anio con la pestana seleccionada ("ENERO 2027" -> 1 / 2027)
  useEffect(() => {
    if (!hojaSeleccionada) return;
    const mesDeLaHoja = mesDeHoja(hojaSeleccionada);
    const anioDeLaHoja = anioDeHoja(hojaSeleccionada);
    if (mesSeleccionado !== mesDeLaHoja || anioSeleccionado !== anioDeLaHoja) {
      setMesSeleccionado(mesDeLaHoja);
      setAnioSeleccionado(anioDeLaHoja);
      guardarSesion(mesDeLaHoja, anioDeLaHoja);
    }
  }, [hojaSeleccionada]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reload when jefe changes area
  useEffect(() => {
    if (esJefe && cargadoRef.current && !cargandoRef.current) {
      cargadoRef.current = false;
      cargarDatosIniciales();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areaSeleccionadaJefe]);

  const recargarDatos = useCallback(async () => { 
    if (cargandoRef.current) return;
    cargadoRef.current = false; 
    await cargarDatosIniciales(); 
  }, [cargarDatosIniciales, cargando]);
  
  const handleHojaChange = useCallback((e) => { 
    if (cargandoRef.current) return;
    const nh = e.target.value; 
    guardarHojaPreferida(areaEfectiva, nh); 
    setHojaSeleccionada(nh);
    setConfig(prev => (prev.sheetName === nh ? prev : { ...prev, sheetName: nh }));
    setMesSeleccionado(mesDeHoja(nh));
    setAnioSeleccionado(anioDeHoja(nh));
    guardarSesion(mesDeHoja(nh), anioDeHoja(nh));  
    setPersonal([]); 
    setTodoElPersonal([]);
    setTurnos({}); setTurnosTexto({}); 
    setTurnosBackup({}); 
    setCambiosArea({}); 
    setFrancosDescartados(false);
    setSeleccionados(new Set());
    setHistorialDeshacer([]);
    setBusqueda('');
    setMensaje(null);
    setErrorCarga(null);
    cargadoRef.current = false; 
    cargandoRef.current = false;
  }, [hojaAMes, anioSeleccionado, areaEfectiva]);

  const handleAreaChangeJefe = useCallback((nuevaArea) => {
    if (nuevaArea !== areaSeleccionadaJefe) {
      setAreaSeleccionadaJefe(nuevaArea);
      // Preserve mes/anio when saving area change
      const sesionActual = JSON.parse(sessionStorage.getItem(STORAGE_SESION) || '{}');
      sessionStorage.setItem(STORAGE_SESION, JSON.stringify({
        ...sesionActual,
        area: nuevaArea,
        responsable,
        esAdmin,
        timestamp: Date.now()
      }));
    }
  }, [areaSeleccionadaJefe, responsable, esAdmin]);

  const handleAreaChangeAdmin = useCallback((nuevaArea) => {
    if (nuevaArea !== areaSeleccionadaAdmin) {
      setAreaSeleccionadaAdmin(nuevaArea);
      setVistaPropia(false);
      // Preserve mes/anio when saving area change
      const sesionActual = JSON.parse(sessionStorage.getItem(STORAGE_SESION) || '{}');
      sessionStorage.setItem(STORAGE_SESION, JSON.stringify({
        ...sesionActual,
        area: nuevaArea,
        responsable,
        esAdmin,
        timestamp: Date.now()
      }));
    }
  }, [areaSeleccionadaAdmin, responsable, esAdmin]);

  const handleCambiarPassword = async (passwordActual, passwordNueva) => {
    try {
      const result = await apiClient.changePassword(passwordActual, passwordNueva);
      return { success: true, message: result.message };
    } catch (error) {
      return { success: false, error: error.message || 'Error al cambiar la contraseña' };
    }
  };

  const cargarHistorialCambios = useCallback(async () => {
    if (!config.sheetId || !config.apiKey) return;
    try {
      const rows = await readSheet(HOJA_CAMBIOS, 'A:I');
      const lista = [];
      for (let i = 1; i < rows.length; i++) {
        const c = rows[i];
        if (!c || !String(c[0] || '').trim()) continue;
        const turnoNuevo = String(c[6] || '').trim();
        lista.push({
          fecha: formatearFechaHistorial(c[0]),
          hora: String(c[1] || '').trim(),
          responsable: String(c[2] || '').trim() || 'ADMIN',
          trabajador: String(c[3] || '').trim(),
          dia: String(c[4] || '').trim(),
          turnoAnterior: String(c[5] || '').trim() || '-',
          turnoNuevo: turnoNuevo || '-',
          turnoNuevoCodigo: NOMBRE_A_CODIGO[turnoNuevo.toUpperCase()] || '',
          tipo: String(c[7] || '').trim() || 'APROBADO_SOLICITUD',
          area: String(c[8] || '').trim()
        });
      }
      setHistorialCambios(lista);
    } catch { console.error('Error al cargar historial de cambios'); }
  }, []);

  const handleAbrirHistorial = useCallback(() => {
    cargarHistorialCambios();
    setModalHistorialAbierto(true);
  }, [cargarHistorialCambios]);

  const registrarEnHistorial = useCallback(async (cambios) => {
    if (!config.appsScriptUrl || !config.sheetId) return;
    
    try {
      const registros = cambios.map(c => ({
        trabajador: c.trabajador || '',
        dia: c.dia || 0,
        turnoAnterior: c.turnoAnterior || '',
        turnoNuevo: c.turnoNuevoCodigo || '',
        responsable: responsable || 'ADMIN',
        area: areaAsignada || '',
        tipo: c.tipo || 'APROBADO_SOLICITUD'
      }));
      
      await postToAppsScript(config.appsScriptUrl, {
        accion: 'registrarCambiosOficiales',
        datos: registros
      });
      
      console.log('Cambios registrados en historial oficial');
    } catch (e) {
      console.error('Error registrando en historial:', e);
    }
  }, [config.appsScriptUrl, config.sheetId, responsable, areaAsignada]);

  useEffect(() => {
    const handleRegistrarCambios = async (e) => {
      const { solicitud, participantes } = e.detail;
      
      if (!participantes || participantes.length === 0) return;
      
      // Persistir cambios aprobados en CELDA_MODIFICADA (para el indicador verde)
      // en la pestana de la solicitud (puede no ser la que esta abierta).
      const hojaMarca = solicitud?.hoja || hojaSeleccionada;
      if (config.appsScriptUrl && hojaMarca) {
        for (const p of participantes) {
          for (const c of (p.cambios || [])) {
            try {
              await postToAppsScript(config.appsScriptUrl, {
                accion: 'registrarCeldaModificada',
                hoja: hojaMarca,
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
      
      const totalCambios = participantes.reduce((acc, p) => acc + (p.cambios?.length || 0), 0);
      if (totalCambios > 0) {
        mostrarMensajeTemporal('success', `${totalCambios} cambio(s) aplicados correctamente`, 3000);
      }
    };
    
    window.addEventListener('registrar-cambios-aprobados', handleRegistrarCambios);
    return () => window.removeEventListener('registrar-cambios-aprobados', handleRegistrarCambios);
  }, [mostrarMensajeTemporal, config.appsScriptUrl, hojaSeleccionada]);

  useEffect(() => {
    const handleDesbloqueo = (e) => { if (e.detail.area === areaAsignada) { setRolHabilitado(true); actualizarEstadoArea(areaAsignada, false); } };
    window.addEventListener('area-desbloqueada', handleDesbloqueo);
    return () => window.removeEventListener('area-desbloqueada', handleDesbloqueo);
  }, [areaAsignada, actualizarEstadoArea]);

  useEffect(() => {
    let timer = null;
    const handleSolicitudAprobada = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => recargarDatos(), 1500);
    };
    window.addEventListener('solicitud-aprobada', handleSolicitudAprobada);
    return () => {
      window.removeEventListener('solicitud-aprobada', handleSolicitudAprobada);
      if (timer) clearTimeout(timer);
    };
  }, [recargarDatos]);

  const handleAbrirSolicitudCambio = useCallback((vista = 'lista') => {
    setVistaInicialSolicitud(vista === 'registro' ? 'registro' : 'lista');
    setModalSolicitudAbierto(true);
  }, []);

  const toggleSeleccion = (empId) => { if (!puedeEditar) return; setSeleccionados(prev => { const n = new Set(prev); n.has(empId) ? n.delete(empId) : n.add(empId); return n; }); };
  const seleccionarTodos = () => { if (!puedeEditar) return; setSeleccionados(new Set(personalFiltrado.map(e => e.id))); };
  const limpiarSeleccion = () => setSeleccionados(new Set());

  const cambiarArea = useCallback(async (empActual, nuevaArea, recargar = true) => {
    if (!puedeEditar) return;
    
    if (!empActual) {
      console.warn('Empleado no encontrado');
      mostrarMensajeTemporal('error', 'Empleado no encontrado', 2000);
      return;
    }
    
    if (empActual.area === nuevaArea) {
      console.log('El area ya es:', nuevaArea);
      return;
    }
    
    console.log('Cambiando area:', { 
      empId: empActual.id, 
      nuevaArea, 
      areaActual: empActual.area,
      hojaActual: hojaActualRef.current 
    });
    
    setCambiosArea(prev => ({ ...prev, [empActual.id]: nuevaArea }));
    
    setTodoElPersonal(prev => 
      prev.map(p => p.id === empActual.id ? { ...p, area: nuevaArea } : p)
    );
    
    setPersonal(prev => {
      const existe = prev.some(p => p.id === empActual.id);
      
      if (existe) {
        const actualizado = prev.map(p => 
          p.id === empActual.id ? { ...p, area: nuevaArea } : p
        );
        return ordenarPersonalPorGrado(actualizado);
      } else {
        if (nuevaArea === areaAsignada || nuevaArea === 'SIN_SERVICIO') {
          const empleadoActualizado = { ...empActual, area: nuevaArea };
          return ordenarPersonalPorGrado([...prev, empleadoActualizado]);
        }
        return prev;
      }
    });
    
    if (config.appsScriptUrl) {
      try {
        await postToAppsScript(config.appsScriptUrl, {
          accion: 'guardarIndividual',
          hoja: hojaActualRef.current,
          fila: empActual.fila,
          colInicio: 'D',
          valores: [nuevaArea]
        });
        
        console.log('Area guardada en Sheets:', nuevaArea);
        
        if (recargar) {
          await recargarDatos();
        }
        
        if (nuevaArea === areaAsignada) {
          mostrarMensajeTemporal('success', `${empActual.nombre} agregado a ${areaAsignada}`, 2500);
        } else if (nuevaArea === 'SIN_SERVICIO') {
          mostrarMensajeTemporal('success', `${empActual.nombre} movido a SIN_SERVICIO`, 2500);
        } else {
          mostrarMensajeTemporal('success', `${empActual.nombre} trasladado a: ${nuevaArea}`, 2500);
        }
      } catch (error) {
        console.error('Error guardando area:', error);
        mostrarMensajeTemporal('error', 'Error al guardar en Sheets. Cambio solo local.', 3000);
      }
    } else {
      console.warn('No se pudo guardar en Sheets: falta Apps Script URL');
    }
  }, [puedeEditar, config.appsScriptUrl, areaAsignada, mostrarMensajeTemporal, recargarDatos]);

  const agregarPersonalDirecto = useCallback(async (emp) => {
    if (agregandoRef.current) {
      console.log('Ya hay una operacion en curso');
      return;
    }
    
    if (!puedeAgregarPersonal) {
      mostrarMensajeTemporal('warning', 'No tienes permisos para agregar personal', 2000);
      return;
    }
    
    if (!emp) {
      mostrarMensajeTemporal('error', 'Personal no encontrado', 2000);
      return;
    }
    
    const areaActual = esJefe ? (areaSeleccionadaJefe || areaAsignada) : areaAsignada;
    
    if (emp.area === areaActual) {
      mostrarMensajeTemporal('warning', `${emp.nombre} ya esta en ${areaActual}`, 2000);
      setMostrarAgregarPersonal(false);
      return;
    }
    
    if (!window.confirm(`Agregar a ${emp.grado} ${emp.nombre} a ${areaActual}?`)) return;
    
    agregandoRef.current = true;
    
    try {
      await cambiarArea(emp, areaActual, true);
      
      setPersonalAAgregar('');
      setBusquedaPersonalAgregar('');
      setMostrarAgregarPersonal(false);
      
    } catch (error) {
      console.error('Error al agregar personal:', error);
      mostrarMensajeTemporal('error', 'Error al agregar personal', 3000);
    } finally {
      agregandoRef.current = false;
    }
  }, [puedeAgregarPersonal, esJefe, areaSeleccionadaJefe, areaAsignada, cambiarArea, mostrarMensajeTemporal]);

  const toggleDiaSemana = (di) => { if (!puedeEditar) return; setDiasSeleccionadosSemana(prev => prev.includes(di) ? prev.filter(d => d !== di) : [...prev, di]); };
  const seleccionarGrupo = (g) => { if (!puedeEditar) return; setDiasSeleccionadosSemana(g.dias); };
  
  const darDeBaja = () => { 
    if (!puedeEditar || seleccionados.size === 0) return; 
    if (!window.confirm(`Mover ${seleccionados.size} personal a SIN_SERVICIO?`)) return; 
    const empleados = personal.filter(p => seleccionados.has(p.id));
    empleados.forEach(emp => cambiarArea(emp, 'SIN_SERVICIO', true)); 
  };
  
  const moverSeleccionados = () => { 
    if (!puedeEditar || !areaDestino || seleccionados.size === 0) return; 
    if (!window.confirm(`Mover ${seleccionados.size} personal a "${areaDestino}"?`)) return; 
    const empleados = personal.filter(p => seleccionados.has(p.id));
    empleados.forEach(emp => cambiarArea(emp, areaDestino, true)); 
    setAreaDestino(''); 
  };
  
  // Cada celda editada va a la cola de guardado: por lotes, en orden (ultimo
  // valor gana), con reintento y persistencia local hasta que el servidor
  // confirma. Antes se enviaba suelta, en paralelo y sin reintento: con
  // ediciones rapidas podia quedar grabado un valor viejo y, si fallaba la
  // red, el cambio se perdia en silencio.
  const guardarCeldaInmediato = useCallback((fila, dia, valor) => {
    if (!hojaSeleccionada || !fila || !dia) return;
    const emp = todoElPersonalRef.current.find(p => p.fila === fila);
    colaGuardado.encolar({ hoja: hojaSeleccionada, fila, dia, valor: codigoATexto(valor), dni: emp?.dni || '' });
  }, [hojaSeleccionada]);

  // Estado de la cola para el indicador de guardado.
  const [estadoGuardado, setEstadoGuardado] = useState(colaGuardado.estado);
  useEffect(() => colaGuardado.suscribir(setEstadoGuardado), []);

  // Estas tres acciones antes solo cambiaban la pantalla y dependian del
  // boton Guardar para enviarse; ahora cada celda afectada va a la cola.
  const limpiarColumna = (dia) => {
    if (!puedeEditar) return;
    if (!window.confirm(`Borrar dia ${dia}?`)) return;
    const conValor = personal.filter(e => turnos[e.id]?.[dia]);
    setTurnos(prev => {
      const n = { ...prev };
      conValor.forEach(e => { n[e.id] = { ...(n[e.id] || {}), [dia]: '' }; });
      return n;
    });
    conValor.forEach(e => guardarCeldaInmediato(e.fila, dia, ''));
    mostrarMensajeTemporal('success', `Dia ${dia} limpiado`, 1500);
  };
  
  const deshacerCambios = () => {
    if (!puedeEditar) return;
    if (!window.confirm('Restaurar el ultimo estado sincronizado? Se desharan los cambios que aun no se confirmaron.')) return;
    personal.forEach(emp => {
      DIAS.forEach(d => {
        const original = turnosBackup[emp.id]?.[d] || '';
        if ((turnos[emp.id]?.[d] || '') !== original) guardarCeldaInmediato(emp.fila, d, original);
      });
    });
    setTurnos(JSON.parse(JSON.stringify(turnosBackup)));
    setHistorialDeshacer([]);
    mostrarMensajeTemporal('success', 'Restaurado al estado original');
  };

  const agregarAlHistorialDeshacer = useCallback((c) => { setHistorialDeshacer(prev => { if (prev.length >= MAX_HISTORIAL_DESHACER) return [c, ...prev.slice(0, MAX_HISTORIAL_DESHACER - 1)]; return [c, ...prev]; }); }, []);
  
  const handleDeshacerUltimoCambio = useCallback(() => {
    if (historialDeshacer.length === 0) { mostrarMensajeTemporal('error', 'No hay cambios para deshacer', 2000); return; }
    const [u, ...r] = historialDeshacer;
    setHistorialDeshacer(r);
    setTurnos(prev => ({ ...prev, [u.empId]: { ...prev[u.empId], [u.dia]: u.turnoAnterior } }));
    const emp = personal.find(p => p.id === u.empId);
    if (emp) guardarCeldaInmediato(emp.fila, u.dia, u.turnoAnterior || '');
    mostrarMensajeTemporal('success', `Deshecho (Dia ${u.dia})`, 2500);
  }, [historialDeshacer, mostrarMensajeTemporal, personal, guardarCeldaInmediato]);
  
  useEffect(() => { const h = (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) { const t = document.activeElement?.tagName?.toLowerCase(); if (t === 'input' || t === 'select' || t === 'textarea') return; e.preventDefault(); handleDeshacerUltimoCambio(); } }; document.addEventListener('keydown', h); return () => document.removeEventListener('keydown', h); }, [handleDeshacerUltimoCambio]);

  // ============================================================
  // USUARIOS ACTIVOS — burbujas en la cabecera (estilo Google Sheets)
  // ============================================================
  const [usuariosActivos, setUsuariosActivos] = useState([]);
  useEffect(() => {
    // Presencia visible SOLO para admins (los demas roles no la usan)
    if (!esAdmin) return;
    let activo = true;
    const verificar = async () => {
      try {
        const result = await apiClient.getActiveUsers();
        const yo = apiClient.getUser();
        const yoId = yo?.id ?? null;
        const yoUsuario = yo?.usuario || yo?.username || '';
        const yoNombre = (yo?.nombre || '').toLowerCase().trim();
        const otros = (result.users || []).filter(u =>
          u.user_id !== yoId &&
          (u.usuario || '') !== yoUsuario &&
          (u.nombre || '').toLowerCase().trim() !== yoNombre
        );
        if (activo) setUsuariosActivos(otros);
      } catch { /* ignore — falla de red o sin permiso */ }
    };

    verificar();
    const it = setInterval(verificar, 10000);
    return () => { activo = false; clearInterval(it); };
  }, [esAdmin]);


  // Persistir celda modificada en Google Sheets via Apps Script
  const persistirCeldaModificada = useCallback((fila, dia, valorAnterior, valorNuevo, tipo = 'directo') => {
    if (!config.appsScriptUrl || !hojaSeleccionada) return;
    postToAppsScript(config.appsScriptUrl, {
      accion: 'registrarCeldaModificada',
      hoja: hojaSeleccionada,
      fila, dia,
      valorAnterior: valorAnterior || '',
      valorNuevo: valorNuevo || '',
      responsable: responsable || 'ADMIN',
      tipo
    }).catch(() => {});
  }, [config.appsScriptUrl, hojaSeleccionada, responsable]);

  // Leer celdas modificadas desde Google Sheets API (CORS OK, funciona cross-device)
  const cargarCeldasModificadasDeSheet = useCallback(async () => {
    if (!config.sheetId || !config.apiKey || !hojaSeleccionada) return new Map();
    try {
      const rows = await readSheet('CELDA_MODIFICADA', 'A:H');
      const mapa = new Map();
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        if (String(row[0] || '') !== hojaSeleccionada) continue;
        const fila = parseInt(row[1]);
        const dia = parseInt(row[2]);
        if (!fila || !dia) continue;
        mapa.set(`${fila}-${dia}`, {
          valorAnterior: String(row[3] || ''),
          valorNuevo: String(row[4] || ''),
          responsable: String(row[5] || ''),
          fecha: row[6] || '',
          tipo: String(row[7] || 'directo')
        });
      }
      return mapa;
    } catch { return new Map(); }
  }, [hojaSeleccionada]);

  // Limpiar celdas modificadas después de guardar (via Apps Script)
  const limpiarCeldasModificadasPersistidas = useCallback(() => {
    if (!config.appsScriptUrl || !hojaSeleccionada) return;
    postToAppsScript(config.appsScriptUrl, {
      accion: 'limpiarCeldasModificadas', hoja: hojaSeleccionada
    }).catch(() => {});
  }, [config.appsScriptUrl, hojaSeleccionada]);

  const guardarCeldaConRegistro = useCallback(async (fila, dia, valor) => {
    if (!config.appsScriptUrl || !hojaSeleccionada) throw new Error('Configuracion incompleta');

    const columna = columnaLetra(4 + dia);
    const valorTexto = codigoATexto(valor);
    // Este guardado (con historial) manda: un toque pendiente de la misma
    // celda no debe llegar despues y pisarlo.
    colaGuardado.descartar(hojaSeleccionada, fila, dia);

    await postToAppsScript(config.appsScriptUrl, {
      accion: 'guardarCelda',
      hoja: hojaSeleccionada,
      fila,
      columna,
      valor: valorTexto,
      responsable: responsable || 'ADMIN',
      area: areaAsignada,
      origen: 'modalCambioTurno',
      registrarHistorial: true
    });
    
    return true;
  }, [config.appsScriptUrl, hojaSeleccionada, areaAsignada, responsable]);

  // El backend marca el rol (todos los meses afectados, ubicando a la persona
  // por DNI/nombre) y deja constancia. Antes se hacia desde aqui sin esperar
  // respuesta, solo para el mes visible y buscando por DNI (con DNI vacio
  // podia marcar a otra persona). Devuelve el resultado al modal.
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
      setTurnos(marcar);
      setTurnosBackup(marcar); // ya esta guardado en la hoja
    }
    return r;
  }, [personal, hojaSeleccionada, setTurnos]);

  const guardarVacaciones = useCallback((vacaciones) => {
    if (!config.appsScriptUrl) return;
    
    postToAppsScript(config.appsScriptUrl, {
      accion: 'registrarVacaciones', datos: vacaciones
    }).catch(err => console.warn('Error guardando vacaciones:', err));
    
    const emp = personal.find(p => p.dni === vacaciones.personal_dni);
    if (!emp) return;
    
    const codigo = vacaciones.codigo || vacaciones.tipo || 'V';
    const inicio = new Date(vacaciones.fecha_inicio + 'T00:00:00');
    const fin = new Date(vacaciones.fecha_fin + 'T00:00:00');
    const ultimoDia = fin > inicio ? new Date(fin) : new Date(inicio);
    if (fin > inicio) ultimoDia.setDate(ultimoDia.getDate() - 1);
    
    let d = new Date(inicio);
    while (d <= ultimoDia) {
      const dia = d.getDate(), mes = d.getMonth() + 1, anio = d.getFullYear();
      if (mes === mesSeleccionado && anio === anioSeleccionado) {
        setTurnos(prev => ({ ...prev, [emp.id]: { ...prev[emp.id], [dia]: codigo } }));
        guardarCeldaInmediato(emp.fila, dia, codigo);
      }
      d.setDate(d.getDate() + 1);
    }
  }, [config.appsScriptUrl, personal, mesSeleccionado, anioSeleccionado, guardarCeldaInmediato, setTurnos]);

  const aplicarPatronAsignacion = useCallback(() => { 
    if (!puedeEditar || seleccionados.size === 0 || diasAfectados.length === 0) { if (seleccionados.size === 0) mostrarMensajeTemporal('warning', 'Seleccione al menos un trabajador', 2000); if (diasAfectados.length === 0) mostrarMensajeTemporal('warning', 'Seleccione al menos un dia de la semana', 2000); return; }
    setTurnos(prev => { const n = { ...prev }; seleccionados.forEach(eid => { if (!n[eid]) n[eid] = {}; diasAfectados.forEach(d => { n[eid][d] = turnoActivo; }); }); return n; });
    seleccionados.forEach(eid => { const emp = personal.find(p => p.id === eid); if (emp) diasAfectados.forEach(d => guardarCeldaInmediato(emp.fila, d, turnoActivo)); });
    mostrarMensajeTemporal('success', `${TURNO_MAP[turnoActivo]?.nombre || turnoActivo} aplicado a ${seleccionados.size} personal (${diasAfectados.length} dias)`, 3000); 
  }, [puedeEditar, seleccionados, diasAfectados, turnoActivo, personal, guardarCeldaInmediato, mostrarMensajeTemporal]);

  const aplicarPatronRotativo = useCallback((patron, dias, inicio = 0) => { 
    if (!puedeEditar || seleccionados.size === 0 || dias.length === 0) return; 
    setTurnos(prev => { const n = { ...prev }; seleccionados.forEach(eid => { if (!n[eid]) n[eid] = {}; dias.forEach((d, idx) => { n[eid][d] = patron[(idx + inicio) % patron.length]; }); }); return n; });
    seleccionados.forEach(eid => { const emp = personal.find(p => p.id === eid); if (emp) dias.forEach((d, idx) => { const valor = patron[(idx + inicio) % patron.length]; guardarCeldaInmediato(emp.fila, d, valor); }); });
    mostrarMensajeTemporal('success', `Patron rotativo aplicado a ${seleccionados.size} personal`, 3000); 
  }, [puedeEditar, seleccionados, personal, guardarCeldaInmediato, mostrarMensajeTemporal]);

  const copiarFila = useCallback((desdeId) => { 
    if (!puedeEditar || seleccionados.size === 0) return; const o = turnos[desdeId] || {}; 
    setTurnos(prev => { const n = { ...prev }; seleccionados.forEach(eid => { if (eid !== desdeId) n[eid] = { ...o }; }); return n; });
    seleccionados.forEach(eid => { if (eid !== desdeId) { const empDestino = personal.find(p => p.id === eid); if (empDestino) Object.entries(o).forEach(([dia, valor]) => { if (valor) guardarCeldaInmediato(empDestino.fila, parseInt(dia), valor); }); } });
    mostrarMensajeTemporal('success', `Fila copiada a ${seleccionados.size - 1} personal`, 3000); 
  }, [puedeEditar, seleccionados, turnos, personal, guardarCeldaInmediato, mostrarMensajeTemporal]);

  const limpiarTurnosSeleccionados = useCallback(() => { 
    if (!puedeEditar || seleccionados.size === 0) return; if (!window.confirm(`Borrar TODOS los turnos de ${seleccionados.size} personal?`)) return; 
    setTurnos(prev => { const n = { ...prev }; seleccionados.forEach(eid => { n[eid] = {}; }); return n; }); 
    seleccionados.forEach(eid => { const emp = personal.find(p => p.id === eid); if (emp) DIAS.forEach(d => { if (turnos[eid]?.[d]) guardarCeldaInmediato(emp.fila, d, ''); }); });
    mostrarMensajeTemporal('success', `Turnos borrados de ${seleccionados.size} personal`, 3000); 
  }, [puedeEditar, seleccionados, personal, turnos, DIAS, guardarCeldaInmediato, mostrarMensajeTemporal]);

  const handleCeldaClick = useCallback((empId, dia) => { 
    if (!puedeEditar) return;
    setTurnos(prev => { const turnoActual = prev[empId]?.[dia] || ''; const turnoNuevo = turnoActual === turnoActivo ? '' : turnoActivo; if (turnoActual === turnoNuevo) return prev;
      const emp = personal.find(p => p.id === empId); if (emp) guardarCeldaInmediato(emp.fila, dia, turnoNuevo);
      agregarAlHistorialDeshacer({ empId, dia, turnoAnterior: turnoActual, turnoNuevo, timestamp: Date.now() }); 
      return { ...prev, [empId]: { ...prev[empId], [dia]: turnoNuevo } }; }); 
  }, [puedeEditar, turnoActivo, personal, guardarCeldaInmediato, agregarAlHistorialDeshacer]);

  const handleKeyDownCelda = useCallback((e, empId, dia) => {
    if (!puedeEditar) return;
    const letra = e.key.toUpperCase(); const teclaTurno = TURNO_MAP[letra];
    if (teclaTurno) { e.preventDefault(); e.stopPropagation(); 
      setTurnos(prev => { const turnoActual = prev[empId]?.[dia] || ''; const turnoNuevo = turnoActual === letra ? '' : letra; 
        if (turnoActual !== turnoNuevo) { const emp = personal.find(p => p.id === empId); if (emp) guardarCeldaInmediato(emp.fila, dia, turnoNuevo);
          agregarAlHistorialDeshacer({ empId, dia, turnoAnterior: turnoActual, turnoNuevo, timestamp: Date.now() }); 
          return { ...prev, [empId]: { ...prev[empId], [dia]: turnoNuevo } }; } return prev; }); 
      const idx = DIAS.indexOf(dia); if (idx < DIAS.length - 1) setTimeout(() => { const nc = document.querySelector(`[data-celda="${empId}-${DIAS[idx+1]}"]`); if (nc) nc.focus(); }, 50); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); 
      setTurnos(prev => { const turnoActual = prev[empId]?.[dia] || ''; if (turnoActual) { const emp = personal.find(p => p.id === empId); if (emp) guardarCeldaInmediato(emp.fila, dia, '');
          agregarAlHistorialDeshacer({ empId, dia, turnoAnterior: turnoActual, turnoNuevo: '', timestamp: Date.now() }); return { ...prev, [empId]: { ...prev[empId], [dia]: '' } }; } return prev; }); return; }
    if (['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); 
      const ie = personalFiltrado.findIndex(p => p.id === empId); const id = DIAS.indexOf(dia); let ne = empId, nd = dia; 
      switch(e.key) { case 'ArrowRight': if(id < DIAS.length-1) nd = DIAS[id+1]; break; case 'ArrowLeft': if(id > 0) nd = DIAS[id-1]; break; case 'ArrowDown': if(ie < personalFiltrado.length-1) ne = personalFiltrado[ie+1].id; break; case 'ArrowUp': if(ie > 0) ne = personalFiltrado[ie-1].id; break; } 
      setTimeout(() => { const nc = document.querySelector(`[data-celda="${ne}-${nd}"]`); if(nc) { nc.focus(); nc.style.boxShadow = '0 0 0 3px rgba(24,140,93,0.5)'; setTimeout(() => { nc.style.boxShadow = ''; }, 300); } }, 30); return; }
  }, [puedeEditar, DIAS, personalFiltrado, personal, agregarAlHistorialDeshacer, guardarCeldaInmediato]);

  const calcularComputo = useCallback((empId) => { let h = 0; DIAS.forEach(d => { const t = TURNO_MAP[turnos[empId]?.[d]||'']; if (t?.horas) h += t.horas; }); return h; }, [turnos, DIAS]);
  
  // Handler para admin/jefe: cambiar mes SOLO actualiza el estado (no recarga hoja)
  const handleMesChange = useCallback((e) => { 
    const nm = parseInt(e.target.value); 
    setMesSeleccionado(nm); 
    guardarSesion(nm, anioSeleccionado); 
  }, [anioSeleccionado]);
  
  const handleAnioChange = useCallback((e) => { 
    const na = parseInt(e.target.value); 
    setAnioSeleccionado(na); 
    guardarSesion(mesSeleccionado, na); 
  }, [mesSeleccionado]);

  // Handler para VistaUsuario: cambiar mes = cambiar hoja y recargar datos
  // IMPORTANTE: Debe limpiar TODO el estado anterior para evitar escribir datos de un mes en otro
  const handleMesChangeUsuario = useCallback((e) => {
    if (cargandoRef.current) return;
    const nm = parseInt(e.target.value);
    const nuevaHoja = nombreHoja(nm, anioSeleccionado);
    guardarHojaPreferida(areaEfectiva, nuevaHoja);
    setHojaSeleccionada(nuevaHoja);
    setConfig(prev => (prev.sheetName === nuevaHoja ? prev : { ...prev, sheetName: nuevaHoja }));
    setMesSeleccionado(nm);
    guardarSesion(nm, anioSeleccionado);
    // Limpiar todo el estado anterior para que no queden datos del mes viejo
    setPersonal([]);
    setTodoElPersonal([]);
    setTurnos({}); setTurnosTexto({});
    setTurnosBackup({});
    setCambiosArea({});
    setFrancosDescartados(false);
    setSeleccionados(new Set());
    setHistorialDeshacer([]);
    setBusqueda('');
    setMensaje(null);
    setErrorCarga(null);
    cargadoRef.current = false;
    cargandoRef.current = false;
  }, [anioSeleccionado, areaAsignada, areaEfectiva]);

  const handleAnioChangeUsuario = useCallback((e) => {
    if (cargandoRef.current) return;
    const na = parseInt(e.target.value);
    // Cambiar de anio = cambiar de pestana ("DICIEMBRE" 2026 <-> "DICIEMBRE 2027").
    const nuevaHoja = nombreHoja(mesSeleccionado, na);
    guardarHojaPreferida(areaEfectiva, nuevaHoja);
    setHojaSeleccionada(nuevaHoja);
    setConfig(prev => (prev.sheetName === nuevaHoja ? prev : { ...prev, sheetName: nuevaHoja }));
    setAnioSeleccionado(na);
    guardarSesion(mesSeleccionado, na);
    // Limpiar todo para evitar datos stale durante la recarga (igual que handleMesChangeUsuario)
    setPersonal([]);
    setTodoElPersonal([]);
    setTurnos({}); setTurnosTexto({});
    setTurnosBackup({});
    setCambiosArea({});
    setFrancosDescartados(false);
    setSeleccionados(new Set());
    setHistorialDeshacer([]);
    setBusqueda('');
    setMensaje(null);
    setErrorCarga(null);
    cargadoRef.current = false;
    cargandoRef.current = false;
  }, [mesSeleccionado, areaEfectiva]);
  
  const registrarCambioTurno = useCallback(async (empId, cambios) => { 
    setTurnos(prev => { 
      const n = { ...prev }; 
      if (!n[empId]) n[empId] = {}; 
      cambios.forEach(c => { 
        n[empId][c.dia] = c.turnoNuevoCodigo; 
      }); 
      return n; 
    }); 
    setCeldasModificadas(prev => {
      const next = new Map(prev);
      cambios.forEach(c => next.set(`${empId}-${c.dia}`, { 
        turnoAnterior: c.turnoAnterior || '', 
        turnoNuevo: c.turnoNuevoCodigo || '', 
        tipo: 'solicitud' 
      }));
      return next;
    });
    // Persistir SOLO cambios del panel admin en Google Sheets (cross-device)
    // Await cada fetch para evitar lock contention con guardarCelda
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
        } catch { /* no-cors errors expected */ }
      }
    }
    mostrarMensajeTemporal('success', `${cambios.length} cambio(s) registrado(s) en el panel`, 3000); 
  }, [mostrarMensajeTemporal, config.appsScriptUrl, hojaSeleccionada, personal, responsable]);

  const handleGuardar = async () => { 
    if (!config.appsScriptUrl) { mostrarMensajeTemporal('error', 'Configure Apps Script primero'); return; } 
    setGuardando(true); 
    try { 
      // Los turnos ya viajaron uno a uno por la cola de guardado: aqui se
      // espera su confirmacion. Si algo no se confirma NO se finaliza (antes
      // se marcaba "guardado" aunque fallara).
      const ok = await colaGuardado.vaciar();
      if (!ok) {
        mostrarMensajeTemporal('error', 'Hay cambios que el servidor aun no confirma. Revise la conexion: se siguen reintentando solos y no se pierden.', 8000);
        return;
      }
      // Traslados de area (columna D) hechos en el panel.
      const celdasArea = [];
      personal.forEach(emp => {
        if (cambiosArea[emp.id] && cambiosArea[emp.id] !== emp.areaOriginal) {
          celdasArea.push({ fila: emp.fila, columna: 'D', valor: cambiosArea[emp.id], ...(emp.dni ? { dni: emp.dni } : {}) });
        }
      });
      if (celdasArea.length) {
        await postToAppsScript(config.appsScriptUrl, { accion: 'guardarLoteCeldas', hoja: hojaSeleccionada, celdas: celdasArea });
      }
      setTurnosBackup(JSON.parse(JSON.stringify(turnos))); guardarRespaldoLocal(); await marcarAreaComoFinalizada();
      setCeldasModificadas(new Map());
      limpiarCeldasModificadasPersistidas();
      if (!esAdmin) { setRolHabilitado(false); actualizarEstadoArea(areaEfectiva, true); } 
      setRolGuardado(true);
      mostrarMensajeTemporal('success', 'Guardado exitoso. ' + (!esAdmin ? 'Rol bloqueado.' : ''), 6000); 
    } catch { guardarRespaldoLocal(); mostrarMensajeTemporal('error', 'Error al guardar. Se guardo respaldo local.', 5000); } 
    finally { setGuardando(false); } 
  };

  const handleVistaPrevia = () => setMostrarVistaPrevia(true);
  const handleConfirmarVistaPrevia = async () => { setMostrarVistaPrevia(false); await handleGuardar(); };
  const handleFinalizar = async () => { if (esAdmin) { await handleGuardar(); return; } if (!window.confirm('Finalizar y guardar el rol? Una vez guardado no podra editarlo.')) return; await handleGuardar(); };
  const handleHabilitar = () => { if (!esAdmin) { mostrarMensajeTemporal('error', 'Solo el administrador puede habilitar.'); return; } if (!window.confirm('Habilitar edicion?')) return; setRolHabilitado(true); actualizarEstadoArea(areaEfectiva, false); desmarcarArea(); setRolGuardado(false); mostrarMensajeTemporal('success', 'Rol habilitado para edicion'); };
  const handleAbrirImpresion = () => setMostrarImpresion(true);
  const handleActualizarEstados = useCallback((ne) => { 
    localStorage.setItem(`${STORAGE_ESTADOS}_${hojaSeleccionada}`, JSON.stringify(ne)); 
    if (ne[areaEfectiva] === true && !esAdmin) { setRolHabilitado(false); setRolGuardado(true); } 
    else if ((ne[areaEfectiva] === false || ne[areaEfectiva] === undefined) && !esAdmin) { setRolHabilitado(true); setRolGuardado(false); } 
  }, [hojaSeleccionada, areaEfectiva, esAdmin]);

  // Memoizar calculos pesados (se recalculan solo cuando cambian dependencias)
  const totalTurnos = useMemo(() => 
    Object.values(turnos).reduce((s, e) => s + Object.values(e).filter(t => t).length, 0),
    [turnos]
  );
  
  const completos = useMemo(() => 
    personal.filter(e => Object.values(turnos[e.id]||{}).filter(t => t).length >= totalDiasMes - 3).length,
    [personal, turnos, totalDiasMes]
  );
  
  const totalHorasRol = useMemo(() => personal.reduce((s, e) => s + calcularComputo(e.id), 0), [personal, calcularComputo]);

  // ============================================================
  // RENDER
  // ============================================================
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col print:bg-white">
      {toast && (
        <div className="fixed top-4 right-4 z-[300] animate-slideInRight max-w-sm">
          <div className={`rounded-xl shadow-2xl border-2 p-4 ${toast.tipo === 'success' ? 'bg-emerald-50 border-emerald-300' : toast.tipo === 'error' ? 'bg-red-50 border-red-300' : 'bg-blue-50 border-blue-300'}`}>
            <div className="flex items-start gap-3">
              <div className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${toast.tipo === 'success' ? 'bg-emerald-500' : toast.tipo === 'error' ? 'bg-red-500' : 'bg-blue-500'}`}>
                <CheckCircle2 className="w-6 h-6 text-white" />
              </div>
              <div className="flex-1 min-w-0"><p className="text-sm font-bold text-gray-800">{toast.titulo}</p><p className="text-xs text-gray-600 mt-0.5">{toast.mensaje}</p></div>
              <button onClick={() => setToast(null)} className="text-gray-400 hover:text-gray-600 flex-shrink-0"><X className="w-4 h-4" /></button>
            </div>
          </div>
        </div>
      )}
      {cargando && <div className="fixed inset-0 bg-white/90 flex items-center justify-center z-50"><div className="text-center"><Loader2 className="w-16 h-16 animate-spin mx-auto mb-4" style={{color:COLOR_PRIMARIO}} /><p className="text-lg font-semibold text-gray-700">Cargando datos del rol...</p><p className="text-sm text-gray-500 mt-2">{areaEfectiva} - {MESES[mesSeleccionado-1]} {anioSeleccionado}</p></div></div>}
      {errorCarga && !cargando && <div className="fixed inset-0 bg-white flex items-center justify-center z-50"><div className="text-center max-w-md p-8"><XCircle className="w-20 h-20 text-red-400 mx-auto mb-4" /><h3 className="text-xl font-bold text-gray-800 mb-2">Error al cargar datos</h3><p className="text-gray-600 mb-6">{errorCarga}</p><button onClick={recargarDatos} className="px-6 py-3 text-white rounded-xl font-bold" style={{backgroundColor:COLOR_PRIMARIO}}><RefreshCw className="w-5 h-5 inline mr-2"/>Reintentar</button></div></div>}

      <Encabezado 
        esAdmin={esAdmin} 
        esVisualizador={esVisualizador}
        vistaPropia={vistaPropia}
        onVistaChange={setVistaPropia}
        mostrarVistaSelector={esVisualizador}
        areaAsignada={(esAdmin || esVisualizador) ? areaSeleccionadaAdmin : (esJefe ? areaSeleccionadaJefe : areaAsignada)}
        responsable={responsable} 
        personalLength={personal.length} 
        rolHabilitado={rolHabilitadoVista}
        usuariosActivos={usuariosActivos}
        onFinalizar={handleFinalizar} 
        onHabilitar={handleHabilitar} 
        onGuardar={handleGuardar} 
        onImprimir={handleAbrirImpresion} 
        onSalir={onSalir} 
        onPanelAdmin={esAdmin ? () => setMostrarPanelAdmin(true) : null} 
        onAbrirCambiosTurno={handleAbrirSolicitudCambio} 
        guardando={guardando}
        onAbrirAdminUsuarios={esAdmin ? onAbrirAdminUsuarios : null}
        onAbrirMesaPartes={onAbrirMesaPartes}
        esTramite={esTramite}
        // Cambiar Contrasena - Visible para todos
        onAbrirCambiarPassword={() => setMostrarCambiarPassword(true)}
        // Tour guiado
        onRestartTour={onRestartTour}
        // Selector de área para jefes
        areaSeleccionadaJefe={areaSeleccionadaJefe}
        onAreaChangeJefe={esJefe ? handleAreaChangeJefe : null}
        areasDisponiblesJefe={areasDisponiblesSelector}
        // Selector de área para admin
        areaSeleccionadaAdmin={areaSeleccionadaAdmin}
        onAreaChangeAdmin={esAdmin ? handleAreaChangeAdmin : null}
        areasDisponiblesAdmin={areasSelectorAdmin}
        hojaSeleccionada={hojaSeleccionada} 
        hojasDisponibles={hojasDisponibles} 
        onHojaChange={handleHojaChange}
        mesSeleccionado={mesSeleccionado} 
        onMesChange={esUsuario ? handleMesChangeUsuario : handleMesChange}
        anioSeleccionado={anioSeleccionado} 
        onAnioChange={esUsuario ? handleAnioChangeUsuario : handleAnioChange}
        onRecargar={puedeRecargar ? recargarDatos : null} 
        cargando={cargando} 
        onDeshacer={null}
        onHistorial={handleAbrirHistorial}
        busqueda={busqueda} 
        onBusquedaChange={setBusqueda} 
        turnoActivo={turnoActivo} 
        onSelectTurno={setTurnoActivo}
        diasSeleccionadosSemana={diasSeleccionadosSemana} 
        onToggleDia={toggleDiaSemana} 
        onSeleccionarGrupo={seleccionarGrupo}
        diasAfectados={diasAfectados} 
        totalDiasMes={totalDiasMes} 
        seleccionadosSize={seleccionados.size} 
        personalFiltradoLength={personalFiltrado.length}
        onSeleccionarTodos={puedeEditar ? seleccionarTodos : null} 
        onLimpiarSeleccion={puedeEditar ? limpiarSeleccion : null} 
        onLimpiarTurnos={puedeEditar ? limpiarTurnosSeleccionados : null}
        mostrarAgregar={mostrarAgregarPersonal} 
        onToggleAgregar={puedeAgregarPersonal ? () => setMostrarAgregarPersonal(!mostrarAgregarPersonal) : null}
        todasLasAreas={todasLasAreas} 
        personalDisponible={personalDisponible}
        busquedaPersonalAgregar={busquedaPersonalAgregar} 
        onBusquedaPersonalAgregarChange={setBusquedaPersonalAgregar}
        onAgregarPersonal={puedeAgregarPersonal ? agregarPersonalDirecto : null}
        totalTurnos={totalTurnos} 
        completos={completos} 
        totalHorasRol={totalHorasRol}
        onAplicarPatron={puedeEditar ? aplicarPatronAsignacion : null} 
        onCopiarFila={puedeEditar ? () => copiarFila([...seleccionados][0]) : null}
        onLimpiarSeleccionados={puedeEditar ? limpiarTurnosSeleccionados : null} 
        onAplicarPatronRotativo={puedeEditar ? aplicarPatronRotativo : null}
        onRegistrarDescanso={() => setModalDescansoAbierto(true)}
        onRegistrarVacaciones={puedeVacaciones ? () => setModalVacacionesAbierto(true) : null}
        // Nuevas props para roles
        esJefe={esJefe}
        esUsuario={esUsuario}
        user={user}
        // Permisos para el encabezado
        puedeEditar={puedeEditar}
        puedeImprimir={puedeImprimir}
        puedeBandeja={puedeBandeja}
        puedeSolicitarCambio={puedeSolicitarCambio}
        puedeDescansoMedico={puedeDescansoMedico}
        puedeVacaciones={puedeVacaciones}
        rolGuardado={rolGuardado}
        onVistaPrevia={null}
        pendingSolicitudesCount={pendingSolicitudesCount}
        pendingMesaPartesCount={pendingMesaPartesCount}
      />

      {mensaje && <div className={`px-4 py-3 text-center text-sm font-medium print:hidden flex items-center justify-center gap-2 ${mensaje.tipo === 'success' ? 'bg-emerald-50 text-emerald-700 border-b border-emerald-200' : mensaje.tipo === 'error' ? 'bg-red-50 text-red-700 border-b border-red-200' : mensaje.tipo === 'warning' ? 'bg-amber-50 text-amber-700 border-b border-amber-200' : 'bg-blue-50 text-blue-700 border-b border-blue-200'}`}>{mensaje.tipo === 'success' && <CheckCircle2 className="w-4 h-4" />}{mensaje.tipo === 'error' && <XCircle className="w-4 h-4" />}{mensaje.tipo === 'warning' && <AlertTriangle className="w-4 h-4" />}{mensaje.tipo === 'info' && <Loader2 className="w-4 h-4 animate-spin" />}{mensaje.texto}</div>}
      {totalFrancosInvalidos > 0 && puedeEditar && !francosDescartados && (
        <div 
          className="px-4 py-3 text-center text-sm font-medium print:hidden bg-red-50 border-b-2 border-red-200 flex items-center justify-center gap-2 cursor-pointer hover:bg-red-100 transition-colors"
          onClick={() => setMostrarModalFrancos(true)}
          title="Click para ver detalles"
        >
          <AlertTriangle className="w-4 h-4 text-red-500 flex-shrink-0"/>
          <span className="text-red-700">
            <strong>{totalFrancosInvalidos}</strong> trabajador(es) con <strong>3 o mas francos (F) consecutivos</strong> 
            ({totalInfraccionesFrancos} infracciones). 
            <span className="font-semibold"> Maximo permitido: 2 francos consecutivos. (No aplica a personal civil)</span>
            <span className="ml-2 text-xs text-red-500 underline">[Ver detalles]</span>
          </span>
          <button
            onClick={(e) => { e.stopPropagation(); descartarFrancos(); }}
            className="ml-3 px-2 py-1 text-xs text-red-600 border border-red-300 rounded hover:bg-red-200 transition-colors"
            title="Descartar aviso por esta sesion"
          >
            Ocultar
          </button>
        </div>
      )}
      {appsScriptError && <div className="px-4 py-2.5 text-center text-xs font-medium print:hidden bg-amber-50 border-b border-amber-300 flex items-center justify-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-500 flex-shrink-0"/><span className="text-amber-800"><strong>Apps Script:</strong> {appsScriptError}</span></div>}

      <FranjaGuardiaWeb personal={todoElPersonal} turnos={turnos} mes={mesSeleccionado} anio={anioSeleccionado}
        areaInicial={areaEfectiva && areaEfectiva !== 'TODAS' ? areaEfectiva : ''} />

      <div className="flex-1 overflow-auto print:overflow-visible">
        {personalFiltrado.length === 0 && !cargando ? (
          <div className="flex items-center justify-center h-64">
            <div className="text-center">
              <User className="w-16 h-16 text-gray-300 mx-auto mb-4"/>
              <p className="text-base text-gray-400">
                {esUsuario ? 'No se encontró su información' : (vistaPropia ? 'No se encontro su fila en este mes' : 'Sin personal en esta area')}
              </p>
              {!rolHabilitadoVista && <p className="text-sm text-gray-400 mt-2">El rol esta bloqueado</p>}
            </div>
          </div>
        ) : (esUsuario || vistaPropia) && personalFiltrado.length === 1 ? (
          <div data-tour="tour-vista-usuario">
            <VistaUsuario
              personalFiltrado={personalFiltrado}
              turnos={turnos}
              DIAS={DIAS}
              mesSeleccionado={mesSeleccionado}
              anioSeleccionado={anioSeleccionado}
              areaAsignada={vistaPropia ? (personalFiltrado[0]?.area || areaAsignada) : areaAsignada}
              responsable={responsable}
              user={user}
              onCeldaClick={vistaPropia ? null : handleCeldaClick}
              // USAR HANDLERS DE USUARIO (cambian hoja + recargan)
              onMesChange={handleMesChangeUsuario}
              onAnioChange={handleAnioChangeUsuario}
              hojasDisponibles={hojasDisponibles}
              onCambiarHoja={(nh) => handleHojaChange({ target: { value: nh } })}
              cargando={cargando}
              rolHabilitado={rolHabilitadoVista}
              celdasModificadas={celdasModificadas}
            />
          </div>
        ) : (
          <div data-tour="tour-tabla-rol">
          <TablaRol 
            personalFiltrado={personalFiltrado} 
            DIAS={DIAS} 
            turnos={turnos} 
            cambiosArea={cambiosArea} 
            rolHabilitado={rolHabilitadoVista} 
            esAdmin={esAdmin} 
            seleccionados={seleccionados} 
            onToggleSeleccion={toggleSeleccion} 
            onSeleccionarTodos={puedeEditar ? seleccionarTodos : null} 
            onLimpiarSeleccion={puedeEditar ? limpiarSeleccion : null} 
            onCambiarArea={(empId, nuevaArea) => {
              const emp = personal.find(p => p.id === empId);
              if (emp && puedeEditar) cambiarArea(emp, nuevaArea, true);
            }} 
            onCeldaClick={puedeEditar ? handleCeldaClick : null} 
            onCeldaKeyDown={puedeEditar ? handleKeyDownCelda : null} 
            onLimpiarColumna={puedeEditar ? limpiarColumna : null} 
            calcularComputo={calcularComputo} 
            onCambioTurno={(emp)=>{if(puedeEditar){setTrabajadorSeleccionado(emp);setModalCambioAbierto(true);}}} 
            todasLasAreas={todasLasAreas} 
            mesSeleccionado={mesSeleccionado} 
            anioSeleccionado={anioSeleccionado} 
            areaAsignada={areaEfectiva}
            responsable={responsable} 
            francosInvalidos={francosInvalidos} 
            idsConFrancosInvalidos={idsConFrancosInvalidos}
            celdasModificadas={celdasModificadas}
            esUsuario={esUsuario}
            user={user}
            soloLectura={!puedeEditar}
          />
          </div>
        )}
      </div>

      {/* Estado de guardado: nunca se pierde un cambio; aqui se ve si ya llego al servidor. */}
      {!esVisualizador && (estadoGuardado.pendientes > 0 || estadoGuardado.enviando || estadoGuardado.ultimoOk > 0) && (
        <div
          title={estadoGuardado.error || ''}
          className={`fixed bottom-4 right-4 z-[150] px-3 py-1.5 rounded-full shadow-lg text-xs font-semibold flex items-center gap-1.5 ${
            estadoGuardado.error && estadoGuardado.pendientes > 0
              ? 'bg-red-500 text-white'
              : estadoGuardado.pendientes > 0 || estadoGuardado.enviando
                ? 'bg-gray-800 text-white'
                : 'bg-white text-emerald-700 border border-emerald-200'
          }`}
        >
          {estadoGuardado.error && estadoGuardado.pendientes > 0 ? (
            <><AlertTriangle className="w-3.5 h-3.5" /> {estadoGuardado.pendientes} sin guardar · reintentando
              <button onClick={() => colaGuardado.vaciar()} className="underline ml-1">Reintentar ya</button></>
          ) : estadoGuardado.pendientes > 0 || estadoGuardado.enviando ? (
            <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Guardando{estadoGuardado.pendientes > 1 ? ` ${estadoGuardado.pendientes} cambios` : ''}...</>
          ) : (
            <><CheckCircle2 className="w-3.5 h-3.5" /> Todo guardado</>
          )}
        </div>
      )}

      <ModalCambioTurno isOpen={modalCambioAbierto} onClose={() => setModalCambioAbierto(false)} trabajador={trabajadorSeleccionado} turnos={turnos} mes={mesSeleccionado} anio={anioSeleccionado} responsable={responsable} onRegistrarCambio={registrarCambioTurno} onGuardarCelda={guardarCeldaConRegistro} />
      <ModalDescansoMedico isOpen={modalDescansoAbierto} onClose={() => setModalDescansoAbierto(false)} personal={personal} medicos={medicos} config={config} onGuardarDescanso={guardarDescansoMedico} onSuccess={mostrarToast} />
      <ModalRegistroVacaciones isOpen={modalVacacionesAbierto} onClose={() => setModalVacacionesAbierto(false)} personal={personal} config={config} onGuardarVacaciones={guardarVacaciones} onSuccess={mostrarToast} />
      <ModalHistorial isOpen={modalHistorialAbierto} onClose={() => setModalHistorialAbierto(false)} historialCambios={historialCambios} />
      
      <ModalSolicitudCambioTurno
        isOpen={modalSolicitudAbierto}
        vistaInicial={vistaInicialSolicitud}
        onClose={() => setModalSolicitudAbierto(false)}
        config={config}
        hoja={hojaSeleccionada}
        mes={mesSeleccionado}
        anio={anioSeleccionado}
        area={areaEfectiva}
        userName={user?.nombre || responsable || 'ADMIN'}
        userRol={user?.rol_principal ?? (user?.roles?.length ? Math.max(...user.roles) : 0)}
        userAreas={user?.areas || []}
        personal={personal}
        companeros={todoElPersonal}
        turnosMap={turnos}
        turnosTexto={turnosTexto}
      />
      
      <ImpresionRol isOpen={mostrarImpresion} onClose={() => setMostrarImpresion(false)} area={areaEfectiva} mes={mesSeleccionado} anio={anioSeleccionado} personal={personalFiltrado} turnos={turnos} responsable={responsable} totalDiasMes={totalDiasMes} />
      <PanelControlAdmin isOpen={mostrarPanelAdmin} onClose={() => setMostrarPanelAdmin(false)} areas={todasLasAreas} config={config} onActualizar={handleActualizarEstados} hojaSeleccionada={hojaSeleccionada} hojasDisponibles={hojasDisponibles} areaAdmin={areaAsignada} />
      <ModalVistaPrevia isOpen={mostrarVistaPrevia} onClose={() => setMostrarVistaPrevia(false)} onConfirmar={handleConfirmarVistaPrevia} area={areaEfectiva} responsable={responsable} mes={mesSeleccionado} anio={anioSeleccionado} personal={personalFiltrado} turnos={turnos} cambiosArea={cambiosArea} DIAS={DIAS} totalTurnos={totalTurnos} totalHoras={totalHorasRol} francosInvalidos={francosInvalidos} totalFrancosInvalidos={totalFrancosInvalidos} />

      <style>{`@media print{@page{size:landscape;margin:10mm}body{-webkit-print-color-adjust:exact;print-color-adjust:exact}.print\\:hidden{display:none!important}}@keyframes slideInRight{from{transform:translateX(100%);opacity:0}to{transform:translateX(0);opacity:1}}.animate-slideInRight{animation:slideInRight 0.3s ease-out}`}</style>

      {/* Modal Cambiar Contraseña */}
      <ModalCambiarPassword
        isOpen={mostrarCambiarPassword}
        onClose={() => setMostrarCambiarPassword(false)}
        onCambiarPassword={handleCambiarPassword}
        usuarioNombre={responsable}
      />

      {/* Modal Francos Invalidos */}
      <ModalFrancosInvalidos
        isOpen={mostrarModalFrancos}
        onClose={() => setMostrarModalFrancos(false)}
        francosInvalidos={francosInvalidos}
        personal={personal}
        onIrAFila={irAFilaEmpleado}
      />
    </div>
  );
};

export default PanelTrabajo;