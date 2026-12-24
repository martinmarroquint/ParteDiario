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
  ArrowRightLeft, Key, UserCog, MoreVertical, CloudOff, Cloud, LogOut, Printer, Info, Lock, Eye, Pencil,
  ChevronDown, ClipboardList, Umbrella, Calculator, CalendarCheck, Wand2, GitCompare, UtensilsCrossed, ShieldAlert, ShieldCheck, BarChart3
} from 'lucide-react';
import {
  SEMANA, slotsSemana as calcularSlotsSemana, semanaInicial, semanaDelDia, totalSemanasMes, rangoSemana,
} from './movil/calendario';
import {
  FilaEmpleado, CabeceraSemana, NavegadorMes, SelectorMes, PaletaTurnos, VistaMiRol,
  HojaInferior, EsqueletoLista, vibrar, SelectorArea, FranjaGuardia,
} from './movil/MovilUI';
import { ahoraLima } from '../../utils/fechaLima';

/** Dia con el que abre un mes: hoy si es el mes actual; si no, el 1. */
const diaInicialMes = (mes, anio) => {
  const h = ahoraLima();
  return h.getMonth() + 1 === mes && h.getFullYear() === anio ? h.getDate() : 1;
};
/** Turnos que siempre aparecen en la barra rapida. */
const TURNOS_BASE = ['M', 'T', 'N', 'MT', 'F', '24', 'V', 'DM'];
import {
  TURNO_MAP, NOMBRE_A_CODIGO, HOJA_CAMBIOS, MESES, ANIOS, COLOR_PRIMARIO,
  DEFAULT_GOOGLE_CONFIG, postToAppsScript, readSheet, getSheetMetadata,
  leerEstadosDelMes, areaBloqueadaEn,
  ordenarPersonalPorGrado, esPersonalCivil, soloHojasMes, hojaInicialParaArea,
  hojaDelMesActual, nombreHoja, parseHoja, aniosDeHojas, mesesDeAnio,
  hojaVecina, codigoATexto,
  esSinServicio,
} from './constantes';
import { colaGuardado } from './services/colaGuardado';
import { useGuardadoVisible } from './services/useGuardadoVisible';
import { escucharCambios } from './services/tiempoReal';
import ModalFrancosInvalidos from './ModalFrancosInvalidos';
import { personasDeGuardia } from './guardia';
import { ausentesDelDia, personalAusenciasVisible } from './ausencias';
import ModalCambiarPassword from './auth/ModalCambiarPassword';
import apiClient from './services/apiClient';
import { parsearHojaMes, leerCeldasModificadas, cambioEstructura, deltaRemoto, lecturaObsoleta, esFilaPropia, celdasVaciasDelArea, mismoDni } from './services/rolMes';
import { useConfirmarRolIncompleto } from './ConfirmarRolIncompleto';
import AvisoMesLejano from './AvisoMesLejano';
import PantallaCarga from '../ui/PantallaCarga';
import { descansosService } from './services/descansosService';
import { useFrancosInvalidos, useFrancosStats } from './hooks/useFrancosInvalidos';
import Diferido, { diferido } from '../ui/Diferido';
import { esSoloDireccion, puedeVerRancho } from './sesionRol';
import { useExoneraciones, diasExoneradosDelMes } from './services/exoneraciones';
// Modales con carga diferida: su codigo se descarga al abrirlos.
const ImpresionRol = diferido(() => import('./ImpresionRol'));
const ModalParteDiario = diferido(() => import('./roleservicio/ModalParteDiario'));
const PanelAdminUsuariosOCR = diferido(() => import('./admin/PanelAdminUsuariosOCR'));
const ModalSolicitudCambioTurno = diferido(() => import('./ModalSolicitudCambioTurno'));
const ModalAusencias = diferido(() => import('./ModalAusencias'));
const ModalSaldoVacaciones = diferido(() => import('./SaldoVacaciones'));
const ModalReporteDescansos = diferido(() => import('./ReporteDescansos'));
const ModalReporteCambios = diferido(() => import('./ReporteCambios'));
const ModalBorradorRol = diferido(() => import('./BorradorRol'));
const CalculadoraTurnos = diferido(() => import('./CalculadoraTurnos'));
const TarjetaMiSaldo = diferido(() => import('./SaldoVacaciones').then(m => ({ default: m.TarjetaMiSaldo })));
const PanelControlAdmin = diferido(() => import('./PanelControlAdmin'));
const ModalDescansoMedico = diferido(() => import('./ModalDescansoMedico'));
const ModalCambioTurno = diferido(() => import('./ModalCambioTurno'));
const ModalHistorial = diferido(() => import('./ModalHistorial'));
const ModalTrasladoArea = diferido(() => import('./ModalTrasladoArea'));
const ModalRancho = diferido(() => import('./ModalRancho'));
const ModalAuditoria = diferido(() => import('./ModalAuditoria'));
const PanelMetricas = diferido(() => import('./PanelMetricas'));
const FichaPersona = diferido(() => import('./movil/FichaPersona'));
const ModalExoneracion = diferido(() => import('./ModalExoneracion'));
const ReporteExoneraciones = diferido(() => import('./ReporteExoneraciones'));
const ReporteMedicos = diferido(() => import('./ReporteMedicos'));

const STORAGE_ESTADOS = 'ocr_estados_areas';
// Secciones del menu, en este orden.
const GRUPOS_MENU = ['Dirección', 'Día a día', 'Rol del mes', 'Reportes del año', 'Administración', 'Cuenta'];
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

const MobileRolView = ({
  areaAsignada,
  responsable,
  esAdmin,
  esVisualizador: esVisualizadorProp = false,
  onSalir,
  todasLasAreas = [],
  medicos = [],
  user = null,
  esUsuario = false,
  esJefe = false,
  pendingSolicitudesCount = 0,
  pendingMesaPartesCount = 0,
  onAbrirMesaPartes = null,
  esTramite = false,
  modoDireccion = null,
}) => {
  // Rol efectivo derivado de `roles`, no solo del flag de sesion.
  const esVisualizador = esVisualizadorProp || (
    Array.isArray(user?.roles) &&
    user.roles.includes(6) &&
    !user.roles.some(r => r !== 6 && r !== 8)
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
  const [semanaActual, setSemanaActual] = useState(() => semanaInicial(ahoraLima().getMonth() + 1, ahoraLima().getFullYear()));
  const [yaCargo, setYaCargo] = useState(false);
  const [selectorMesAbierto, setSelectorMesAbierto] = useState(false);
  const [paletaAbierta, setPaletaAbierta] = useState(false);
  const [selectorAreaAbierto, setSelectorAreaAbierto] = useState(false);
  const [mostrarParteDiario, setMostrarParteDiario] = useState(false);
  const [mostrarAusencias, setMostrarAusencias] = useState(false);
  const [mostrarSaldo, setMostrarSaldo] = useState(false);
  const [mostrarDescansos, setMostrarDescansos] = useState(false);
  const [mostrarRancho, setMostrarRancho] = useState(false);
  const [mostrarAuditoria, setMostrarAuditoria] = useState(false);
  const [mostrarMetricas, setMostrarMetricas] = useState(false);
  // Ficha de una persona (tocar su nombre en la lista) y persona para los registros.
  const [fichaEmp, setFichaEmp] = useState(null);
  const [personaRegistro, setPersonaRegistro] = useState(null);
  const [mostrarExoneracion, setMostrarExoneracion] = useState(false);
  const [mostrarReporteExo, setMostrarReporteExo] = useState(false);
  const [mostrarRankingMedicos, setMostrarRankingMedicos] = useState(false);
  // Descanso medico: solo jefes (y Direccion en modo gestion) y el admin.
  const puedeDescansoMedico = (esAdmin || esJefe) && !esVisualizador && !esSoloDireccion(user);
  const [mostrarCambios, setMostrarCambios] = useState(false);
  const [mostrarBorrador, setMostrarBorrador] = useState(false);
  const [confirmarIncompleto, avisoIncompleto] = useConfirmarRolIncompleto();
  const [calculadoraAbierta, setCalculadoraAbierta] = useState(false);
  const [toast, setToast] = useState(null);
  // Que mostrar del guardado: discreto (ver services/useGuardadoVisible).
  const guardadoVisible = useGuardadoVisible();
  const [menuAbierto, setMenuAbierto] = useState(false);
  // Admin: area a mostrar ('TODAS' o una area). Se recuerda en la sesion.
  const [filtroArea, setFiltroArea] = useState(() => {
    try { return sessionStorage.getItem(STORAGE_FILTRO_AREA) || 'TODAS'; } catch { return 'TODAS'; }
  });
  useEffect(() => {
    try { sessionStorage.setItem(STORAGE_FILTRO_AREA, filtroArea); } catch { /* noop */ }
  }, [filtroArea]);

  // ============================================
  // NAVEGACIÓN MES/AÑO
  // ============================================
  const mesActualNum = ahoraLima().getMonth() + 1;
  const anioActualNum = ahoraLima().getFullYear();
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
  // "Ver bandeja" del aviso de solicitudes nuevas.
  useEffect(() => {
    const abrir = () => { setVistaInicialSolicitud('lista'); setModalSolicitudAbierto(true); };
    window.addEventListener('abrir-bandeja-solicitudes', abrir);
    return () => window.removeEventListener('abrir-bandeja-solicitudes', abrir);
  }, []);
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
  // Exoneraciones de esfuerzo fisico: punto ambar en los dias exonerados.
  const { exoneraciones } = useExoneraciones(anioSeleccionado);
  const diasExonerados = useMemo(
    () => diasExoneradosDelMes(personal, exoneraciones, anioSeleccionado, mesSeleccionado),
    [personal, exoneraciones, anioSeleccionado, mesSeleccionado]);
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
  }, []);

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
  // Se reintenta si falla: antes un solo fallo (red movil lenta) dejaba la
  // lista de meses vacia toda la sesion y el Control de areas no navegaba.
  const reintentoHojasRef = useRef(null);
  useEffect(() => () => clearTimeout(reintentoHojasRef.current), []);
  const cargarHojas = useCallback(async (intento = 0) => {
    try {
      const h = await getSheetMetadata();
      const hMeses = soloHojasMes(h);
      if (!hMeses.length) throw new Error('El libro no devolvio pestanas de mes');
      setHojasDisponibles(hMeses);

      // Apps Script health check eliminado — el backend maneja las escrituras
      setAppsScriptError('');

      const hojaElegida = hojaInicialParaArea(areaAsignada, {}, hMeses);
      setConfig(prev => {
        if (prev.sheetName === hojaElegida) return prev;
        return { ...prev, sheetName: hojaElegida };
      });
    } catch (e) {
      console.error('Error al cargar hojas:', e);
      if (intento < 4) {
        clearTimeout(reintentoHojasRef.current);
        reintentoHojasRef.current = setTimeout(() => cargarHojas(intento + 1), 3000 * (intento + 1));
      }
    }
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
  // true/false segun ESTADOS; null si no se pudo leer (se conserva el ultimo
  // estado conocido en vez de desbloquear por un fallo de red).
  const verificarAreaFinalizadaEnSheets = useCallback(async () => {
    if (esAdmin) return false;
    try {
      return areaBloqueadaEn(await leerEstadosDelMes(hojaSeleccionada), areaAsignada);
    } catch {
      return null;
    }
  }, [areaAsignada, esAdmin, hojaSeleccionada]);

  const estadoAreaGuardado = useCallback(() => {
    try {
      const g = localStorage.getItem(`${STORAGE_ESTADOS}_${hojaSeleccionada}`);
      return g ? JSON.parse(g)[areaAsignada] === true : false;
    } catch { return false; }
  }, [areaAsignada, hojaSeleccionada]);

  // Tiempo real: relee ESTADOS cuando llega un aviso de cambios.
  const refrescarBloqueoRef = useRef(null);
  useEffect(() => {
    refrescarBloqueoRef.current = async () => {
      if (esAdmin || esVisualizador) return;
      const leido = await verificarAreaFinalizadaEnSheets();
      if (leido === null) return;
      setRolHabilitado(!leido); actualizarEstadoArea(areaAsignada, leido);
    };
  }, [esAdmin, esVisualizador, verificarAreaFinalizadaEnSheets, actualizarEstadoArea, areaAsignada]);

  // ============================================
  // CARGA DE DATOS - CORREGIDA
  // ============================================
  // `silencioso`: recarga de fondo por tiempo real (ver PanelTrabajo).
  const cargarDatos = useCallback(async (opciones) => {
    if (!config.sheetId || !hojaSeleccionada) return;
    if (cargadoRef.current || cargandoRef.current) {
      console.log('⏳ Carga ya completada o en progreso, omitiendo');
      return;
    }
    const silencioso = opciones?.silencioso === true;

    cargandoRef.current = true;
    if (!silencioso) { setCargando(true); setErrorCarga(null); }

    try {
      const rows = await readSheet(hojaSeleccionada, 'A:AJ', { fresco: silencioso });

      if (silencioso && rows.length < 2) { cargadoRef.current = true; return; }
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

      // Logica compartida con la vista de escritorio (services/rolMes).
      const { todos, turnos: tObj, textos: txObj } = parsearHojaMes(rows, totalDiasMes, hojaSeleccionada);
      const asignadas = [...(user?.areas || []), ...(esVisualizador ? (user?.areas_consulta || []) : [])].filter(Boolean).map(a => a.trim().toUpperCase());
      const filtrados = todos.filter((emp) => {
        const af = emp.area;
        // Dado de baja / liberado (SIN_SERVICIO): no aparece en ningun rol.
        if (esSinServicio(af)) return false;
        if (esAdmin) return true;
        if (esVisualizador) {
          // Lector: sus areas asignadas (sin areas = todo) + su propia fila.
          return (asignadas.length === 0 || asignadas.includes(af.toUpperCase()))
            || esFilaPropia(emp, user);
        }
        if (esJefe) return af === areaAsignada || esFilaPropia(emp, user);
        if (esUsuario && user) return esFilaPropia(emp, user); // DNI primero, luego nombre
        return af === areaAsignada;
      });

      // Verificar si el área está bloqueada
      const leido = await verificarAreaFinalizadaEnSheets();
      const bloqueadoPorBoton = leido === null ? estadoAreaGuardado() : leido;
      if (esAdmin) { setRolHabilitado(true); }
      else if (esVisualizador) { setRolHabilitado(false); }
      else { setRolHabilitado(!bloqueadoPorBoton); actualizarEstadoArea(areaAsignada, bloqueadoPorBoton); }

      setPersonal(ordenarPersonalPorGrado(filtrados));
      setTodoElPersonal(todos);
      setTurnos(tObj); setTurnosTexto(txObj);
      setTurnosBackup(JSON.parse(JSON.stringify(tObj)));

      // Marcas de celdas modificadas (siempre se reemplazan: limpia el mes anterior).
      const mapaMod = await leerCeldasModificadas(hojaSeleccionada);
      if (mapaMod) setCeldasModificadas(mapaMod);

      cargadoRef.current = true;
      setYaCargo(true);

    } catch (e) {
      console.error('Error al cargar datos:', e);
      if (silencioso) cargadoRef.current = true; else setErrorCarga(e.message);
    }
    finally {
      cargandoRef.current = false;
      if (!silencioso) setCargando(false);
    }
  }, [config.sheetId, hojaSeleccionada, totalDiasMes, areaAsignada, esAdmin, esVisualizador, verificarAreaFinalizadaEnSheets, estadoAreaGuardado, actualizarEstadoArea, esJefe, esUsuario, user]);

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
        // Igual que en PC: guardar el desbloqueo localmente. Si la recarga no
        // corre (ya habia una en curso), el estado guardado no queda "bloqueado".
        actualizarEstadoArea(areaAsignada, false);
        cargadoRef.current = false;
        cargarDatos();
      }
    };
    window.addEventListener('area-desbloqueada', handleDesbloqueo);
    return () => window.removeEventListener('area-desbloqueada', handleDesbloqueo);
  }, [areaAsignada, cargarDatos, esVisualizador, actualizarEstadoArea]);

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
    // fresco: con Google caido no se aplica una copia vieja (revertia celdas).
    const rows = await readSheet(hoja, 'A:AJ', { fresco: true });
    if (hoja !== hojaActualRef.current || cargandoRef.current || !cargadoRef.current) return;
    // Lectura vacia = fallo de lectura, no un rol vacio.
    if (rows.length < 2) return;
    // Copia vieja (anterior a celdas ya guardadas por este equipo): descartar.
    if (lecturaObsoleta(rows, hoja, inicioLectura)) return;

    // Cambio de estructura (altas, bajas, filas movidas): recarga en silencio.
    const todos = todoElPersonalRef.current;
    if (cambioEstructura(rows, todos)) {
      cargadoRef.current = false;
      cargarDatosRef.current?.({ silencioso: true });
      return;
    }

    // Lo que este dispositivo edito y aun no se confirmo manda sobre la lectura.
    const { turnos: nuevos, textos } = deltaRemoto(
      rows, todos, turnosRef.current, hoja, totalDiasMesRef.current, inicioLectura);
    if (nuevos) {
      turnosRef.current = nuevos;
      setTurnos(nuevos);
      setTurnosBackup(nuevos);
    }
    if (todos.length) setTurnosTexto(textos);

    // Marcas de celdas modificadas (punto verde).
    const mapa = await leerCeldasModificadas(hoja, { fresco: true });
    if (mapa && hoja === hojaActualRef.current) setCeldasModificadas(mapa);

    // Bloqueo del area (el admin pudo bloquear/desbloquear desde otro equipo).
    if (refrescarBloqueoRef.current) await refrescarBloqueoRef.current();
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

  const hoyFecha = ahoraLima();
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
    const h = ahoraLima();
    if (h.getMonth() + 1 === mesNavegacion && h.getFullYear() === anioNavegacion) setSemanaActual(semanaInicial(mesNavegacion, anioNavegacion));
    else resetNavegacion(h.getMonth() + 1, h.getFullYear());
  }, [mesNavegacion, anioNavegacion, resetNavegacion]);

  const enHoy = esMesHoy && slotsSemana.some(s => s.esHoy);

  // De guardia hoy (oficial de permanencia y clase de dia), de todo el rol:
  // un jefe tambien ve quien esta de guardia aunque sea de otra area.
  const guardiaHoy = useMemo(() => {
    if (!esMesHoy) return [];
    const d = ahoraLima().getDate();
    return personasDeGuardia(todoElPersonal, p => turnos[p.id]?.[d] || '');
  }, [esMesHoy, todoElPersonal, turnos]);

  // Vacaciones / descanso medico: el admin ve todas las areas; jefe y
  // consulta solo las suyas; el usuario comun no ve este modulo.
  const personalAusencias = useMemo(
    () => personalAusenciasVisible(esAdmin ? todoElPersonal : personal, { esAdmin, esJefe, esVisualizador, user }),
    [esAdmin, esJefe, esVisualizador, user, todoElPersonal, personal],
  );
  const ausentesHoy = useMemo(() => {
    if (!esMesHoy || !personalAusencias) return null;
    const d = ahoraLima().getDate();
    return ausentesDelDia(personalAusencias, p => turnos[p.id]?.[d] || '');
  }, [esMesHoy, personalAusencias, turnos]);


  const personalFiltrado = useMemo(() => {
    let r = personal;
    // Admin: ve todo el personal; el filtro por area evita una lista enorme.
    if ((esAdmin || (esVisualizador && !vistaPropia)) && filtroArea && filtroArea !== 'TODAS') {
      const fa = filtroArea.trim().toUpperCase();
      r = r.filter(p => String(p.area || '').trim().toUpperCase() === fa);
    }
    if (vistaPropia) {
      r = r.filter(p => esFilaPropia(p, user));
    } else if (esVisualizador || esJefe) {
      // En la vista del area no se mezcla la fila propia si es de otra area.
      const asignadas = [...(user?.areas || []), ...(esVisualizador ? (user?.areas_consulta || []) : [])].filter(Boolean).map(a => a.trim().toUpperCase());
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
    // Solo al cambiar el personal (carga del mes): con `turnos` la barra se
    // reordenaria en cada toque y el boton cambiaria de lugar bajo el dedo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
  // TRASLADO DE AREA (admin): misma accion que en PC (columna D de la hoja del mes)
  // ============================================
  const [trasladoPersonas, setTrasladoPersonas] = useState(null);
  const abrirTraslado = useCallback((emp) => { if (esAdmin && rolHabilitado) setTrasladoPersonas([emp]); }, [esAdmin, rolHabilitado]);
  const ejecutarTraslado = useCallback(async (personas, destino) => {
    if (!esAdmin || !config.appsScriptUrl || !hojaSeleccionada) { mostrarToast('Configuracion incompleta', 'error'); return; }
    const aMover = personas.filter(p => p.area !== destino);
    const movidos = new Set();
    for (const emp of aMover) {
      try {
        await postToAppsScript(config.appsScriptUrl, { accion: 'guardarIndividual', hoja: hojaSeleccionada, fila: emp.fila, colInicio: 'D', valores: [destino] });
        movidos.add(emp.id);
      } catch (e) {
        console.error('Error trasladando', emp.nombre, e);
      }
    }
    if (movidos.size) {
      const conArea = (lista) => lista.map(p => (movidos.has(p.id) ? { ...p, area: destino } : p));
      setPersonal(prev => conArea(prev));
      setTodoElPersonal(prev => conArea(prev));
    }
    const fallidos = aMover.length - movidos.size;
    if (fallidos > 0) mostrarToast(`No se pudo trasladar a ${fallidos} persona(s). Revise la conexion.`, 'error');
    else if (movidos.size) mostrarToast(movidos.size === 1 ? `${aMover[0].nombre} trasladado a ${destino}` : `${movidos.size} personas trasladadas a ${destino}`, 'success');
    setSeleccionados(new Set());
  }, [esAdmin, config.appsScriptUrl, hojaSeleccionada, mostrarToast]);

  // Borrador del mes: sugerencias por persona, solo para celdas vacias.
  const areaBorrador = esAdmin ? (filtroArea && filtroArea !== 'TODAS' ? filtroArea : '') : areaAsignada;
  const empDeBorrador = useCallback((p) => (p.dni && personalRef.current.find(e => mismoDni(e.dni, p.dni)))
    || personalRef.current.find(e => e.fila === p.fila), []);
  const aplicarBorrador = useCallback((personas) => {
    const cambios = [];
    personas.forEach((p) => {
      const emp = empDeBorrador(p);
      if (!emp) return;
      Object.entries(p.sugerencias || {}).forEach(([dia, codigo]) => {
        if (!turnosRef.current?.[emp.id]?.[Number(dia)]) cambios.push({ empId: emp.id, dia: Number(dia), codigo });
      });
    });
    const n = aplicarCeldas(cambios);
    mostrarToast(n ? `Borrador aplicado: ${n} celdas. Revise antes de finalizar.` : 'No quedaban celdas vacías', n ? 'success' : 'info');
  }, [empDeBorrador, aplicarCeldas, mostrarToast]);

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
  const guardarCeldaConRegistro = useCallback(async (fila, dia, valor, sustento = null) => {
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
        // Con N° de oficio queda como CAMBIO_POR_OFICIO en el registro anual.
        origen: sustento?.documento ? 'cambioPorOficio' : 'modalCambioTurno',
        documento: sustento?.documento || '',
        motivo: sustento?.motivo || '',
        dni: sustento?.dni || '',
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
    // El visualizador siempre queda en solo lectura, aunque se desbloquee el area.
    if (esAdmin || esVisualizador) return;
    if (ne[areaAsignada] === true) setRolHabilitado(false);
    else if (ne[areaAsignada] === false || ne[areaAsignada] === undefined) setRolHabilitado(true);
  }, [hojaSeleccionada, areaAsignada, esAdmin, esVisualizador]);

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
    if (!esAdmin) {
      // Celdas en blanco: aviso detallado (reemplaza la confirmacion generica).
      const vacias = celdasVaciasDelArea(personal, turnos, areaAsignada, totalDiasMes);
      if (vacias.length) { if (!(await confirmarIncompleto(vacias))) return; }
      else if (!window.confirm('Finalizar el rol del area? Luego no podra editarlo.')) return;
    }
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
    return <PantallaCarga mensaje={`Cargando el rol de ${MESES[mesSeleccionado - 1].toLowerCase()} ${anioSeleccionado}…`} />;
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
    // Reposo: "Guardado" fijo. El spinner solo si tarda; el aviso solo si el
    // servidor lleva un rato sin responder (antes cambiaba en cada toque).
    const { fase } = guardadoVisible;
    if (fase === 'error') return { icono: CloudOff, texto: 'Sin conexión', clase: 'bg-amber-400 text-amber-950', titulo: 'Sus cambios están a salvo en este equipo y se enviarán solos' };
    if (fase === 'guardando') return { icono: Loader2, texto: 'Guardando', clase: 'bg-white/20 text-white', girar: true, titulo: 'Enviando cambios al servidor' };
    return { icono: Cloud, texto: 'Guardado', clase: 'bg-white/15 text-white/90', titulo: 'Todos los cambios estan guardados' };
  })();
  const IconoGuardado = indicadorGuardado.icono;

  const accionesMenu = [
    modoDireccion && (modoDireccion.gestion
      ? { icono: Eye, grupo: 'Dirección', texto: 'Ver todas las áreas (solo lectura)', onClick: () => { setMenuAbierto(false); modoDireccion.onCambiar(false); } }
      : { icono: Pencil, grupo: 'Dirección', texto: `Editar rol de ${modoDireccion.area}`, onClick: () => { setMenuAbierto(false); modoDireccion.onCambiar(true); } }),
    esAdmin && { icono: Shield, grupo: 'Administración', texto: 'Control de areas (abrir / cerrar rol)', onClick: () => setMostrarPanelAdmin(true) },
    esAdmin && { icono: BarChart3, grupo: 'Administración', texto: 'Métricas del personal', onClick: () => setMostrarMetricas(true) },
    esAdmin && { icono: ShieldCheck, grupo: 'Administración', texto: 'Auditoría del sistema', onClick: () => setMostrarAuditoria(true) },
    esAdmin && { icono: History, grupo: 'Administración', texto: 'Historial de cambios', onClick: handleAbrirHistorial },
    esAdmin && { icono: UserCog, grupo: 'Administración', texto: 'Administrar usuarios', onClick: () => setMostrarAdminUsuarios(true) },
    (esAdmin || esTramite) && onAbrirMesaPartes && { icono: FileText, grupo: 'Administración', texto: 'Mesa de Partes', badge: pendingMesaPartesCount, onClick: onAbrirMesaPartes },
    { icono: Inbox, grupo: 'Día a día', texto: esAdmin || esJefe ? 'Bandeja de solicitudes' : 'Mis solicitudes', badge: pendingSolicitudesCount, onClick: () => { setVistaInicialSolicitud('lista'); setModalSolicitudAbierto(true); } },
    { icono: ClipboardList, grupo: 'Día a día', texto: 'Parte diario (rol del día)', onClick: () => setMostrarParteDiario(true) },
    puedeDescansoMedico && { icono: Stethoscope, grupo: 'Día a día', texto: 'Registrar descanso médico', onClick: () => setModalDescansoAbierto(true) },
    puedeDescansoMedico && { icono: ShieldAlert, grupo: 'Día a día', texto: 'Exoneración de esfuerzo físico', onClick: () => setMostrarExoneracion(true) },
    ((esAdmin && !esVisualizador) || puedeVerRancho(user)) && { icono: UtensilsCrossed, grupo: 'Día a día', texto: 'Rancho del día (Excel)', onClick: () => setMostrarRancho(true) },
    !!personalAusencias && { icono: Umbrella, grupo: 'Día a día', texto: 'Vacaciones y descansos del mes', onClick: () => setMostrarAusencias(true) },
    !esUsuario && { icono: CalendarCheck, grupo: 'Reportes del año', texto: `Vacaciones ${anioSeleccionado}`, onClick: () => setMostrarSaldo(true) },
    (esAdmin || esJefe) && !esVisualizador && rolHabilitado && { icono: Wand2, grupo: 'Rol del mes', texto: 'Borrador del mes (sugerido)', onClick: () => {
      if (!areaBorrador) { mostrarToast('Elija un área en el filtro para preparar su borrador', 'info'); return; }
      setMostrarBorrador(true);
    } },
    (esAdmin || esJefe) && !esVisualizador && { icono: GitCompare, grupo: 'Reportes del año', texto: `Cambios de turno ${anioSeleccionado}`, onClick: () => setMostrarCambios(true) },
    (esAdmin || esJefe) && !esVisualizador && { icono: Stethoscope, grupo: 'Reportes del año', texto: `Descansos médicos ${anioSeleccionado}`, onClick: () => setMostrarDescansos(true) },
    (esAdmin || esJefe) && !esVisualizador && { icono: ShieldAlert, grupo: 'Reportes del año', texto: `Exoneraciones ${anioSeleccionado}`, onClick: () => setMostrarReporteExo(true) },
    (esAdmin || esJefe) && !esVisualizador && { icono: Stethoscope, grupo: 'Reportes del año', texto: `Médicos ${anioSeleccionado} (ranking)`, onClick: () => setMostrarRankingMedicos(true) },
    !esUsuario && { icono: Calculator, grupo: 'Rol del mes', texto: 'Calculadora de turnos (con vacaciones)', onClick: () => setCalculadoraAbierta(true) },
    { icono: Printer, grupo: 'Rol del mes', texto: 'Imprimir rol', onClick: () => setMostrarImpresion(true) },
    { icono: RefreshCw, grupo: 'Cuenta', texto: 'Recargar datos', onClick: () => { cargadoRef.current = false; cargarDatos(); } },
    { icono: Key, grupo: 'Cuenta', texto: 'Cambiar contraseña', onClick: () => setMostrarCambiarPassword(true) },
    { icono: LogOut, grupo: 'Cuenta', texto: 'Cerrar sesión', peligro: true, onClick: async () => {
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
    <>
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
    {/* Quien edita: aviso si el mes esta lejos del actual (mes equivocado) */}
    {!esUsuario && !vistaPropia && !esVisualizador && (
      <AvisoMesLejano hoja={hojaSeleccionada} hojasDisponibles={hojasDisponibles}
        onIr={(h) => { const p = parseHoja(h); if (p) resetNavegacion(p.mes, p.anio); }} />
    )}
    </>
  );

  const hojasComunes = (
    <>
      <Diferido abierto={mostrarParteDiario}>
        <ModalParteDiario isOpen={mostrarParteDiario} onClose={() => setMostrarParteDiario(false)} />
      </Diferido>
      <Diferido abierto={mostrarAusencias}>
        <ModalAusencias isOpen={mostrarAusencias} onClose={() => setMostrarAusencias(false)}
          personal={personalAusencias || []} turnos={turnos} mes={mesSeleccionado} anio={anioSeleccionado}
          areaInicial={esAdmin ? (filtroArea !== 'TODAS' ? filtroArea : '') : ''} todasLasAreas={!!esAdmin} />
      </Diferido>
      {avisoIncompleto}
      <Diferido abierto={mostrarBorrador}>
        <ModalBorradorRol isOpen={mostrarBorrador} onClose={() => setMostrarBorrador(false)}
          hoja={hojaSeleccionada} area={areaBorrador}
          turnosActuales={(p) => { const e = empDeBorrador(p); return e ? turnos[e.id] : {}; }}
          onAplicar={aplicarBorrador} />
      </Diferido>
      <Diferido abierto={mostrarCambios}>
        <ModalReporteCambios isOpen={mostrarCambios} onClose={() => setMostrarCambios(false)} anio={anioSeleccionado}
          areaInicial={esAdmin ? (filtroArea !== 'TODAS' ? filtroArea : '') : ''} />
      </Diferido>
      <Diferido abierto={mostrarDescansos}>
        <ModalReporteDescansos isOpen={mostrarDescansos} onClose={() => setMostrarDescansos(false)} anio={anioSeleccionado}
          areaInicial={esAdmin ? (filtroArea !== 'TODAS' ? filtroArea : '') : ''} />
      </Diferido>
      <Diferido abierto={mostrarSaldo}>
        <ModalSaldoVacaciones isOpen={mostrarSaldo} onClose={() => setMostrarSaldo(false)} anio={anioSeleccionado}
          areaInicial={esAdmin ? (filtroArea !== 'TODAS' ? filtroArea : '') : ''} />
      </Diferido>
      <Diferido abierto={calculadoraAbierta} fallback={null}>
        <CalculadoraTurnos abierta={calculadoraAbierta} onCerrar={() => setCalculadoraAbierta(false)}
          diasMesSugerido={totalDiasMes} clasePanel="bottom-24" />
      </Diferido>
      {(esAdmin || esVisualizador) && (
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
          {/* Agrupado por secciones: lo de todos los dias primero, la cuenta al final */}
          {GRUPOS_MENU.map((g) => {
            const items = accionesMenu.filter(a => a.grupo === g);
            if (!items.length) return null;
            return (
              <div key={g} className="pt-2">
                <p className="px-5 pb-1 text-[11px] font-bold uppercase tracking-wide text-slate-400">{g}</p>
                {items.map((a) => {
                  const Icono = a.icono;
                  return (
                    <button key={a.texto} onClick={() => { setMenuAbierto(false); a.onClick(); }}
                      className={`w-full px-5 h-12 flex items-center gap-3.5 text-left text-[15px] font-semibold active:bg-slate-50 ${a.peligro ? 'text-rose-600' : 'text-slate-800'}`}>
                      <span className={`w-9 h-9 rounded-xl grid place-items-center ${a.peligro ? 'bg-rose-50' : 'bg-slate-100'}`}><Icono className={`w-[18px] h-[18px] ${a.peligro ? 'text-rose-500' : 'text-slate-500'}`} /></span>
                      <span className="flex-1">{a.texto}</span>
                      {a.badge > 0 && <span className="bg-rose-500 text-white text-[11px] font-bold rounded-full min-w-[22px] h-[22px] grid place-items-center px-1.5">{a.badge > 99 ? '99+' : a.badge}</span>}
                    </button>
                  );
                })}
              </div>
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
            <VistaMiRol emp={emp} turnosEmp={turnos[emp.id] || {}} anio={anioSeleccionado} mes={mesSeleccionado} celdasModificadas={celdasModificadas}
              diasExo={diasExonerados.get(emp.id) || null}
              saldo={(
                <Diferido fallback={null}>
                  <TarjetaMiSaldo anio={anioSeleccionado} usuario={user} incrustada />
                </Diferido>
              )} />
          </div>
        )}

        <Diferido fallback={null}>
          <CalculadoraTurnos diasMesSugerido={totalDiasMes} claseBoton="bottom-24 right-4" clasePanel="bottom-40" />
        </Diferido>

        <div className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 safe-area-bottom">
          <div className="max-w-md mx-auto px-4 py-3 flex gap-2">
            {puedeDescansoMedico && (
              <button onClick={() => setModalDescansoAbierto(true)}
                className="h-12 px-4 rounded-2xl bg-sky-50 text-sky-700 text-[14px] font-bold flex items-center justify-center gap-1.5 flex-shrink-0 active:scale-95 transition">
                <Stethoscope className="w-5 h-5" /> Descanso
              </button>
            )}
            <button onClick={() => { setVistaInicialSolicitud('registro'); setModalSolicitudAbierto(true); }}
              className="flex-1 min-w-0 h-12 text-white rounded-2xl text-[15px] font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition shadow-lg shadow-emerald-900/10"
              style={{ backgroundColor: COLOR_PRIMARIO }}>
              <ArrowRightLeft className="w-5 h-5 flex-shrink-0" /> <span className="truncate">Solicitar cambio de turno</span>
            </button>
          </div>
        </div>

        {hojasComunes}

        <Diferido abierto={modalSolicitudAbierto}>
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
            companeros={todoElPersonal.filter(p => !esSinServicio(p.area))}
            turnosMap={turnos}
            turnosTexto={turnosTexto}
          />
        </Diferido>
        <Diferido abierto={mostrarImpresion}>
          <ImpresionRol
            isOpen={mostrarImpresion} onClose={() => setMostrarImpresion(false)}
            area={areaAsignada} mes={mesSeleccionado} anio={anioSeleccionado}
            personal={personalFiltrado} turnos={turnos} responsable={responsable} totalDiasMes={totalDiasMes}
          />
        </Diferido>
        <Diferido abierto={modalDescansoAbierto}>
          <ModalDescansoMedico
            isOpen={modalDescansoAbierto}
            onClose={() => { setModalDescansoAbierto(false); setPersonaRegistro(null); }}
            personaInicial={personaRegistro}
            personal={personal}
            medicos={medicos}
            config={config}
            onGuardarDescanso={guardarDescansoMedico}
            onSuccess={(t) => mostrarToast(t?.titulo ? `${t.titulo}: ${t.mensaje}` : String(t?.mensaje || t || ''), t?.tipo || 'success')}
          />
        </Diferido>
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
    : esVisualizador
      ? (filtroArea && filtroArea !== 'TODAS' ? filtroArea : (!(user?.areas || []).filter(Boolean).length ? 'Todas las áreas' : areaAsignada))
      : areaAsignada;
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

      {!esVisualizador && guardadoVisible.fase === 'error' && (
        <div className="px-3 py-2.5 bg-amber-50 border-b border-amber-200 flex items-center gap-2">
          <CloudOff className="w-4 h-4 text-amber-600 flex-shrink-0" />
          <p className="text-[12px] text-amber-900 flex-1 leading-snug">
            <strong>Sin conexión con el servidor.</strong> Sus cambios están a salvo en este equipo y se enviarán solos.
          </p>
          <button onClick={() => colaGuardado.vaciar()} className="h-8 px-3 rounded-lg bg-amber-600 text-white text-[12px] font-bold flex-shrink-0">Reintentar</button>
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
        {(esAdmin || esVisualizador) && areasConConteo.length > 1 && (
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
                  onTrasladar={esAdmin ? abrirTraslado : null}
                  diasExo={diasExonerados.get(emp.id) || null}
                  onAbrirFicha={(esAdmin || esJefe) && !esVisualizador ? setFichaEmp : null}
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
                {esAdmin && (
                  <button onClick={() => setTrasladoPersonas(listaVisible.filter(p => seleccionados.has(p.id)))}
                    className="h-7 px-2.5 rounded-full bg-slate-100 text-slate-700 text-[12px] font-bold flex items-center gap-1 active:bg-slate-200">
                    <ArrowRightLeft className="w-3.5 h-3.5" /> Trasladar
                  </button>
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
                {puedeDescansoMedico && <button onClick={() => setModalDescansoAbierto(true)}
                  className="flex-1 h-12 rounded-2xl bg-sky-50 text-sky-700 text-[13px] font-bold flex items-center justify-center gap-1.5 active:scale-95 transition">
                  <Stethoscope className="w-4 h-4" /> Descanso
                </button>}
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
        <Diferido abierto={!!trasladoPersonas}>
          {trasladoPersonas && (
            <ModalTrasladoArea
              personas={trasladoPersonas}
              areas={(todasLasAreas || []).filter(a => a !== 'TODAS')}
              onConfirmar={(destino) => ejecutarTraslado(trasladoPersonas, destino)}
              onClose={() => setTrasladoPersonas(null)}
            />
          )}
        </Diferido>
      )}
      {esAdmin && (
        <Diferido abierto={modalCambioAbierto}>
          <ModalCambioTurno
            isOpen={modalCambioAbierto} onClose={() => setModalCambioAbierto(false)}
            trabajador={trabajadorSeleccionado} turnos={turnos}
            mes={mesSeleccionado} anio={anioSeleccionado} responsable={responsable}
            onRegistrarCambio={registrarCambioTurno}
            onGuardarCelda={guardarCeldaConRegistro}
          />
        </Diferido>
      )}

      {esAdmin && (
        <Diferido abierto={modalHistorialAbierto}>
          <ModalHistorial isOpen={modalHistorialAbierto} onClose={() => setModalHistorialAbierto(false)} historialCambios={historialCambios} />
        </Diferido>
      )}

      {esAdmin && (
        <Diferido abierto={mostrarPanelAdmin}>
          <PanelControlAdmin
            isOpen={mostrarPanelAdmin} onClose={() => setMostrarPanelAdmin(false)}
            areas={todasLasAreas} config={config} onActualizar={handleActualizarEstados}
            hojaSeleccionada={hojaSeleccionada} hojasDisponibles={hojasDisponibles}
            areaAdmin={areaAsignada}
          />
        </Diferido>
      )}

      <Diferido abierto={modalSolicitudAbierto}>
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
          companeros={todoElPersonal.filter(p => !esSinServicio(p.area))}
          turnosMap={turnos}
          turnosTexto={turnosTexto}
        />
      </Diferido>

      <Diferido abierto={modalDescansoAbierto}>
        <ModalDescansoMedico
          isOpen={modalDescansoAbierto}
          onClose={() => { setModalDescansoAbierto(false); setPersonaRegistro(null); }}
            personaInicial={personaRegistro}
          personal={personal}
          medicos={medicos}
          config={config}
          onGuardarDescanso={guardarDescansoMedico}
          onSuccess={(t) => mostrarToast(t?.titulo ? `${t.titulo}: ${t.mensaje}` : String(t?.mensaje || t || ''), t?.tipo || 'success')}
        />
      </Diferido>

      <Diferido abierto={mostrarRancho}>
        <ModalRancho onClose={() => setMostrarRancho(false)} />
      </Diferido>
      <Diferido abierto={!!fichaEmp}>
        {fichaEmp && (
          <FichaPersona emp={fichaEmp} onClose={() => setFichaEmp(null)}
            hojaInicial={hojaSeleccionada} hojasDisponibles={hojasDisponibles}
            turnosIniciales={turnos[fichaEmp.id] || {}} celdasModificadas={celdasModificadas}
            exoneraciones={exoneraciones}
            onDescanso={puedeDescansoMedico ? (p) => { setPersonaRegistro(p); setModalDescansoAbierto(true); } : null}
            onExoneracion={puedeDescansoMedico ? (p) => { setPersonaRegistro(p); setMostrarExoneracion(true); } : null} />
        )}
      </Diferido>
      <Diferido abierto={mostrarMetricas}>
        <PanelMetricas onClose={() => setMostrarMetricas(false)} />
      </Diferido>
      <Diferido abierto={mostrarAuditoria}>
        <ModalAuditoria onClose={() => setMostrarAuditoria(false)}
          onVerCambiosRol={() => { setMostrarAuditoria(false); handleAbrirHistorial(); }} />
      </Diferido>
      <Diferido abierto={mostrarExoneracion}>
        <ModalExoneracion isOpen={mostrarExoneracion} onClose={() => { setMostrarExoneracion(false); setPersonaRegistro(null); }} medicos={medicos}
          personaInicial={personaRegistro}
          personal={personal} anio={anioSeleccionado} onSuccess={mostrarToast} />
      </Diferido>
      <Diferido abierto={mostrarRankingMedicos}>
        <ReporteMedicos isOpen={mostrarRankingMedicos} onClose={() => setMostrarRankingMedicos(false)} anio={anioSeleccionado} />
      </Diferido>
      <Diferido abierto={mostrarReporteExo}>
        <ReporteExoneraciones isOpen={mostrarReporteExo} onClose={() => setMostrarReporteExo(false)} anio={anioSeleccionado} />
      </Diferido>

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

      <Diferido abierto={mostrarImpresion}>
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
      </Diferido>

      {/* Modal Cambiar Contraseña - Todos los usuarios */}
      <ModalCambiarPassword
        isOpen={mostrarCambiarPassword}
        onClose={() => setMostrarCambiarPassword(false)}
        onCambiarPassword={handleCambiarPassword}
        usuarioNombre={responsable}
      />

      {/* Panel Admin Usuarios - Solo admin */}
      {esAdmin && (
        <Diferido abierto={mostrarAdminUsuarios}>
          <PanelAdminUsuariosOCR
            isOpen={mostrarAdminUsuarios}
            onClose={() => setMostrarAdminUsuarios(false)}
            areasSistema={todasLasAreas}
          />
        </Diferido>
      )}
    </div>
  );
};

export default React.memo(MobileRolView);