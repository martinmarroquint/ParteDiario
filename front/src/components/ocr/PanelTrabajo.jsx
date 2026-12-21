// src/components/ocr/PanelTrabajo.jsx
// VERSION COMPLETA - CON CAMBIO DE CONTRASEÑA Y TODOS LOS ROLES
// ADMIN, JEFE (Área/Departamento/División), USUARIO BASE

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  X, AlertTriangle, Loader2, RefreshCw, CheckCircle2, XCircle, User, Eye, ArrowRightLeft, Undo2,
} from 'lucide-react';
import {
  TURNO_MAP, NOMBRE_A_CODIGO, HOJA_CAMBIOS, COLOR_PRIMARIO, MESES,
  DEFAULT_GOOGLE_CONFIG, postToAppsScript, readSheet, getSheetMetadata,
  leerEstadosDelMes, areaBloqueadaEn,
  ordenarPersonalPorGrado, esPersonalCivil, soloHojasMes, guardarHojaPreferida,
  hojaDelMesActual, nombreHoja, mesDeHoja, anioDeHoja, codigoATexto,
  esSinServicio,
} from './constantes';
import Encabezado from './Encabezado';
import TablaRol from './TablaRol';
import VistaUsuario from './VistaUsuario';
import ModalRegistroVacaciones from './ModalRegistroVacaciones';
import ModalCambiarPassword from './auth/ModalCambiarPassword';
import FranjaGuardiaWeb from './FranjaGuardiaWeb';
import { personalAusenciasVisible } from './ausencias';
import ModalFrancosInvalidos from './ModalFrancosInvalidos';
import { useFrancosInvalidos, useFrancosStats } from './hooks/useFrancosInvalidos';
import apiClient from './services/apiClient';
import { parsearHojaMes, leerCeldasModificadas, cambioEstructura, deltaRemoto, lecturaObsoleta, esFilaPropia, celdasVaciasDelArea, mismoDni } from './services/rolMes';
import { useConfirmarRolIncompleto } from './ConfirmarRolIncompleto';
import AvisoMesLejano from './AvisoMesLejano';
import PantallaCarga from '../ui/PantallaCarga';
import { descansosService } from './services/descansosService';
import { colaGuardado } from './services/colaGuardado';
import { useGuardadoVisible } from './services/useGuardadoVisible';
import { escucharCambios } from './services/tiempoReal';
import Diferido, { diferido } from '../ui/Diferido';
import { esSoloDireccion } from './sesionRol';
import { useExoneraciones, diasExoneradosDelMes } from './services/exoneraciones';
// Modales con carga diferida: su codigo se descarga al abrirlos.
const ModalVistaPrevia = diferido(() => import('./ModalVistaPrevia'));
const ImpresionRol = diferido(() => import('./ImpresionRol'));
const PanelControlAdmin = diferido(() => import('./PanelControlAdmin'));
const ModalSolicitudCambioTurno = diferido(() => import('./ModalSolicitudCambioTurno'));
const ModalDescansoMedico = diferido(() => import('./ModalDescansoMedico'));
const ModalExoneracion = diferido(() => import('./ModalExoneracion'));
const ReporteExoneraciones = diferido(() => import('./ReporteExoneraciones'));
const ModalCambioTurno = diferido(() => import('./ModalCambioTurno'));
const ModalHistorial = diferido(() => import('./ModalHistorial'));
const ModalBorradorRol = diferido(() => import('./BorradorRol'));
const CalculadoraTurnos = diferido(() => import('./CalculadoraTurnos'));
const ModalTrasladoArea = diferido(() => import('./ModalTrasladoArea'));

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


const guardarSesion = (mes, anio) => {
  try {
    const s = JSON.parse(sessionStorage.getItem(STORAGE_SESION) || '{}');
    s.mes = mes; s.anio = anio;
    sessionStorage.setItem(STORAGE_SESION, JSON.stringify(s));
  } catch { /* almacenamiento no disponible */ }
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

const claveArea = (a) => String(a || '').trim().replace(/\s+/g, ' ').toUpperCase();

const PanelTrabajo = ({
  areaAsignada,
  responsable,
  esAdmin,
  esVisualizador: esVisualizadorProp = false,
  onSalir,
  todasLasAreas,
  medicos = [],
  onAbrirAdminUsuarios = null,
  onAbrirMesaPartes = null,
  onRestartTour = null,
  esTramite = false,
  esJefe = false,
  esUsuario = false,
  user = null,
  modoDireccion = null,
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

  // Areas que gestiona (edita y aprueba) y areas que solo consulta (ver).
  // Todo lo que puede ver: sus areas + las de consulta.
  const areasVisibles = useMemo(
    () => areasUnicas([...(user?.areas || []), ...(user?.areas_consulta || [])]),
    [user]
  );
  // Vacaciones / descansos medicos: el admin ve todas las areas; jefe y
  // consulta solo las suyas; el usuario comun no ve este modulo (null).
  const personalAusencias = useMemo(
    () => personalAusenciasVisible(todoElPersonal, { esAdmin, esJefe, esVisualizador, user }),
    [todoElPersonal, esAdmin, esJefe, esVisualizador, user]
  );
  // El area abierta es de consulta si no esta entre las que gestiona.
  const areaEsConsulta = useMemo(() => {
    if (esAdmin || !areaEfectiva || areaEfectiva === 'TODAS') return false;
    const gestion = new Set((user?.areas || []).map(claveArea));
    return !gestion.has(claveArea(areaEfectiva));
  }, [esAdmin, areaEfectiva, user]);

  // Un visualizador con areas asignadas no debe quedar en 'TODAS'.
  useEffect(() => {
    if (!esVisualizador) return;
    const asignadas = areasVisibles;
    if (asignadas.length && (areaSeleccionadaAdmin === 'TODAS' || !asignadas.includes(areaSeleccionadaAdmin))) {
      setAreaSeleccionadaAdmin(asignadas[0]);
    }
  }, [esVisualizador, areasVisibles, areaSeleccionadaAdmin]);

  const [rolHabilitado, setRolHabilitado] = useState(() => {
    if (esAdmin) return true;
    try { const g = localStorage.getItem(`${STORAGE_ESTADOS}_${config.sheetName || hojaDelMesActual()}`); if (g) { const e = JSON.parse(g); if (e[areaAsignada] === true) return false; } } catch { /* sin estado guardado */ }
    return true;
  });

  const [modalCambioAbierto, setModalCambioAbierto] = useState(false);
  const [modalDescansoAbierto, setModalDescansoAbierto] = useState(false);
  const [modalExoneracionAbierto, setModalExoneracionAbierto] = useState(false);
  const [reporteExoAbierto, setReporteExoAbierto] = useState(false);
  const [modalVacacionesAbierto, setModalVacacionesAbierto] = useState(false);
  const [modalSolicitudAbierto, setModalSolicitudAbierto] = useState(false);
  // 'lista' = bandeja/mis solicitudes; 'registro' = formulario de nuevo cambio.
  const [vistaInicialSolicitud, setVistaInicialSolicitud] = useState('lista');
  const [trabajadorSeleccionado, setTrabajadorSeleccionado] = useState(null);
  const [historialCambios, setHistorialCambios] = useState([]);
  const [modalHistorialAbierto, setModalHistorialAbierto] = useState(false);
  const [mostrarImpresion, setMostrarImpresion] = useState(false);
  const [mostrarPanelAdmin, setMostrarPanelAdmin] = useState(false);
  const [mostrarAgregarPersonal, setMostrarAgregarPersonal] = useState(false);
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
      const asignadas = areasVisibles;
      return asignadas.length ? todasLasAreas.filter(a => asignadas.includes(a)) : todasLasAreas;
    } else if (esJefe && user) {
      // Primero las que gestiona; despues las de consulta (solo ver).
      return areasVisibles;
    } else if (esUsuario) {
      return user?.area ? [user.area] : [];
    }
    return [];
  }, [esAdmin, esVisualizador, esJefe, esUsuario, todasLasAreas, user, areasVisibles]);

  // Opciones del selector de area grande (admin / visualizador).
  const areasSelectorAdmin = useMemo(() => {
    const base = areasUnicas(todasLasAreas.filter(a => a !== 'TODAS' && a !== 'SIN_SERVICIO'));
    if (esVisualizador) {
      const asignadas = areasVisibles;
      if (asignadas.length) {
        const filtradas = base.filter(a => asignadas.includes(a));
        return filtradas.length ? filtradas : asignadas;
      }
    }
    return ['TODAS', ...base];
  }, [todasLasAreas, esVisualizador, areasVisibles]);

  // Personal filtrado según rol y área seleccionada
  const personalFiltradoPorRol = useMemo(() => filtrarPorRol().filter(p => !esSinServicio(p.area)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [esAdmin, esVisualizador, esJefe, esUsuario, personal, areaSeleccionadaAdmin, areaSeleccionadaJefe, areaAsignada, user, vistaPropia, areasVisibles]);
  // Dado de baja / liberado (SIN_SERVICIO): no aparece en ningun rol.
  function filtrarPorRol() {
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
        const asignadas = areasVisibles;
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
  }

  // Exoneraciones de esfuerzo fisico: punto ambar en los dias exonerados.
  const { exoneraciones } = useExoneraciones(anioSeleccionado);
  const diasExonerados = useMemo(
    () => diasExoneradosDelMes(personal, exoneraciones, anioSeleccionado, mesSeleccionado),
    [personal, exoneraciones, anioSeleccionado, mesSeleccionado]);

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
  // Un area de consulta se ve igual que la propia pero nunca se edita.
  const puedeEditar = rolHabilitado && (esAdmin || esJefe) && !esVisualizador && !areaEsConsulta;
  const puedeAgregarPersonal = (esAdmin || esJefe) && !esVisualizador && !areaEsConsulta;
  const puedeImprimir = esJefe || esAdmin || esVisualizador;
  const puedeRecargar = esAdmin || esJefe || esVisualizador;
  const puedeBandeja = true;
  // Solicitar un cambio no modifica el rol: lo aprueban los jefes.
  // El admin cambia el rol directamente; el lector solo consulta.
  const puedeSolicitarCambio = !esAdmin && (!esVisualizador || user?.puedeSolicitar === true);
  // Descanso medico: solo jefes (y Direccion en modo gestion) y el admin.
  // Usuarios y lectores no lo registran.
  const puedeDescansoMedico = (esAdmin || esJefe) && !esVisualizador && !esSoloDireccion(user);
  const puedeVacaciones = (esAdmin || esJefe) && !esVisualizador && !areaEsConsulta;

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

  // true/false segun ESTADOS; null si no se pudo leer (el llamador conserva
  // el ultimo estado conocido en vez de desbloquear por un fallo de red).
  const verificarAreaFinalizadaEnSheets = useCallback(async () => {
    if (esAdmin) return false;
    try {
      return areaBloqueadaEn(await leerEstadosDelMes(hojaSeleccionada), areaEfectiva);
    } catch {
      return null;
    }
  }, [areaEfectiva, esAdmin, hojaSeleccionada]);

  const estadoAreaGuardado = useCallback(() => {
    try {
      const g = localStorage.getItem(`${STORAGE_ESTADOS}_${hojaSeleccionada}`);
      return g ? JSON.parse(g)[areaEfectiva] === true : false;
    } catch { return false; }
  }, [areaEfectiva, hojaSeleccionada]);

  // Tiempo real: cuando el admin bloquea/desbloquea, el aviso de cambios llega
  // a todos los paneles abiertos y aqui se relee ESTADOS (antes solo se veia
  // al recargar la pagina).
  const refrescarBloqueoRef = useRef(null);
  useEffect(() => {
    refrescarBloqueoRef.current = async () => {
      if (esAdmin) return;
      const leido = await verificarAreaFinalizadaEnSheets();
      if (leido === null) return;
      setRolHabilitado(!leido); setRolGuardado(leido); actualizarEstadoArea(areaEfectiva, leido);
    };
  }, [esAdmin, verificarAreaFinalizadaEnSheets, actualizarEstadoArea, areaEfectiva]);

  // Lanzan si el servidor no confirma: nunca se muestra "bloqueado" o
  // "habilitado" si la hoja ESTADOS no quedo asi.
  const marcarAreaComoFinalizada = useCallback(async () => {
    if (!config.appsScriptUrl) throw new Error('Sin conexion de escritura configurada');
    await postToAppsScript(config.appsScriptUrl, { accion: 'marcarFinalizado', mes: hojaSeleccionada, area: areaEfectiva });
    setRolGuardado(true);
  }, [config.appsScriptUrl, areaEfectiva, hojaSeleccionada]);

  const desmarcarArea = useCallback(async () => {
    if (!config.appsScriptUrl) throw new Error('Sin conexion de escritura configurada');
    await postToAppsScript(config.appsScriptUrl, { accion: 'desmarcarFinalizado', mes: hojaSeleccionada, area: areaEfectiva });
    setRolGuardado(false);
  }, [config.appsScriptUrl, areaEfectiva, hojaSeleccionada]);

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

  // `silencioso`: recarga disparada por el tiempo real (otro usuario cambio la
  // estructura). No tapa la pantalla con la carga, no vacia la tabla ante una
  // lectura vacia/vieja y, si falla, conserva lo que se ve en vez del error.
  const cargarDatosIniciales = useCallback(async (opciones) => {
    if (!hojaSeleccionada) return;
    if (cargadoRef.current || cargandoRef.current) return;
    const silencioso = opciones?.silencioso === true;

    cargandoRef.current = true;
    if (!silencioso) { setCargando(true); setErrorCarga(null); }
    try {
      const rows = await readSheet(hojaSeleccionada, 'A:AJ', { fresco: silencioso });
      if (silencioso && rows.length < 2) { cargadoRef.current = true; return; }
      if (rows.length < 2) {
        setPersonal([]); setTodoElPersonal([]); setTurnos({}); setTurnosTexto({}); setTurnosBackup({}); setCambiosArea({});
        cargadoRef.current = true; return;
      }

      // Logica compartida con la vista movil (services/rolMes).
      const { todos, turnos: tObj, textos: txObj, areas: cObj } = parsearHojaMes(rows, totalDiasMes, hojaSeleccionada);

      const leido = await verificarAreaFinalizadaEnSheets();
      const bloqueadoPorBoton = leido === null ? estadoAreaGuardado() : leido;
      if (esAdmin) { setRolHabilitado(true); }
      else { setRolHabilitado(!bloqueadoPorBoton); actualizarEstadoArea(areaEfectiva, bloqueadoPorBoton); }

      setTodoElPersonal(todos);

      let personalInicial = todos;
      if (esUsuario && user) {
        // Fila propia: por DNI (usuario de ingreso) y, si no hay, por nombre.
        personalInicial = todos.filter(p => esFilaPropia(p, user));
      } else if (esJefe) {
        const areaActual = areaSeleccionadaJefe || areaAsignada;
        personalInicial = todos.filter(p => p.area === areaActual || esFilaPropia(p, user));
      }

      setPersonal(ordenarPersonalPorGrado(personalInicial));
      setTurnos(tObj); setTurnosTexto(txObj); setTurnosBackup(JSON.parse(JSON.stringify(tObj))); setCambiosArea(cObj);

      // Marcas de celdas modificadas (siempre se reemplazan: limpia el mes anterior).
      const mapaMod = await leerCeldasModificadas(hojaSeleccionada);
      if (mapaMod) setCeldasModificadas(mapaMod);

      const estadoGuardado = localStorage.getItem(`${STORAGE_ESTADOS}_${hojaSeleccionada}`);
      if (estadoGuardado) {
        const e = JSON.parse(estadoGuardado);
        // Usar SIEMPRE el area efectiva (la seleccionada ahora): si un jefe
        // maneja varias jefaturas, el estado de bloqueo debe corresponder al
        // area que se esta viendo, no al area asignada al iniciar la sesion.
        setRolGuardado(e[areaEfectiva] === true);
      }

      cargadoRef.current = true;
    } catch (e) {
      console.error('Error al cargar datos:', e);
      // Recarga de fondo fallida: se conserva lo visible; el proximo aviso reintenta.
      if (silencioso) cargadoRef.current = true; else setErrorCarga(e.message);
    }
    finally { cargandoRef.current = false; if (!silencioso) setCargando(false); }
  }, [hojaSeleccionada, totalDiasMes, areaEfectiva, areaAsignada, areaSeleccionadaJefe, esAdmin, verificarAreaFinalizadaEnSheets, estadoAreaGuardado, actualizarEstadoArea, esJefe, esUsuario, user]);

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
      // fresco: si Google no respondio NO se aplica nada (una copia vieja
      // revertia celdas recien guardadas: "aparecian y desaparecian").
      const rows = await readSheet(hojaSeleccionada, 'A:AJ', { fresco: true });
      if (cargandoRef.current || !cargadoRef.current) return;
      // Lectura vacia con personal cargado = fallo de lectura, no un rol vacio.
      if (rows.length < 2) return;
      // Lectura anterior a celdas que este equipo YA guardo (copia vieja del
      // servidor): aplicarla borraria de la pantalla lo recien llenado.
      if (lecturaObsoleta(rows, hojaSeleccionada, inicioLectura)) return;
      const todos = todoElPersonalRef.current;

      // Cambio de estructura -> recarga completa EN SILENCIO (sin pantalla de
      // carga que tape lo que el usuario hace; lo pendiente sigue en la cola).
      if (cambioEstructura(rows, todos)) {
        cargadoRef.current = false;
        cargarDatosRef.current && cargarDatosRef.current({ silencioso: true });
        return;
      }

      // Se aplica el valor remoto en toda celda que este equipo no tenga en
      // la cola de guardado (pendiente, en vuelo o recien confirmada despues
      // de iniciar esta lectura). Asi se ve al instante lo de otros usuarios
      // y nunca se pisa lo que uno esta editando.
      // FUNCIONAL (prev => ...): se calcula sobre el estado MAS RECIENTE. Antes
      // se partia de una copia (turnosRef) que podia no tener aun las ultimas
      // celdas tecleadas, y al reemplazar el estado esas celdas se borraban de
      // la pantalla hasta la siguiente lectura (se guardaban igual).
      const { textos: nuevosTextos } = deltaRemoto(
        rows, todos, turnosRef.current, hojaSeleccionada, totalDiasMes, inicioLectura);
      setTurnos(prev => deltaRemoto(rows, todos, prev, hojaSeleccionada, totalDiasMes, inicioLectura).turnos || prev);
      setTurnosBackup(prev => deltaRemoto(rows, todos, prev, hojaSeleccionada, totalDiasMes, inicioLectura).turnos || prev);
      if (todos.length) setTurnosTexto(nuevosTextos);

      // Marcas de celdas modificadas (punto verde) de esta pestana.
      const mapa = await leerCeldasModificadas(hojaSeleccionada, { fresco: true });
      if (mapa) setCeldasModificadas(mapa);

      // Bloqueo del area (el admin pudo bloquear/desbloquear desde otro equipo).
      if (refrescarBloqueoRef.current) await refrescarBloqueoRef.current();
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
  }, [cargarDatosIniciales]);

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
  }, [areaEfectiva]);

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
  }, [config.sheetId, config.apiKey]);

  const handleAbrirHistorial = useCallback(() => {
    cargarHistorialCambios();
    setModalHistorialAbierto(true);
  }, [cargarHistorialCambios]);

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
    // areaEfectiva: un jefe con varias jefaturas ve otra area distinta a la asignada.
    const handleDesbloqueo = (e) => { if (e.detail.area === areaEfectiva) { setRolHabilitado(true); setRolGuardado(false); actualizarEstadoArea(areaEfectiva, false); } };
    window.addEventListener('area-desbloqueada', handleDesbloqueo);
    return () => window.removeEventListener('area-desbloqueada', handleDesbloqueo);
  }, [areaEfectiva, actualizarEstadoArea]);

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

  // "Ver bandeja" del aviso de solicitudes nuevas.
  useEffect(() => {
    const abrir = () => handleAbrirSolicitudCambio('lista');
    window.addEventListener('abrir-bandeja-solicitudes', abrir);
    return () => window.removeEventListener('abrir-bandeja-solicitudes', abrir);
  }, [handleAbrirSolicitudCambio]);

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

  // ============================================================
  // TRASLADO DE AREA (menu ⋯ de la fila o "Trasladar" de la seleccion)
  // Accion deliberada: modal con destino + confirmar, y "Deshacer" unos segundos.
  // ============================================================
  const [trasladoPersonas, setTrasladoPersonas] = useState(null);   // personas a trasladar (modal abierto)
  const [trasladosSesion, setTrasladosSesion] = useState({});       // empId -> area de la que salio
  const [ultimoTraslado, setUltimoTraslado] = useState(null);       // { items: [{ emp, desde }], destino }

  useEffect(() => {
    if (!ultimoTraslado) return;
    const t = setTimeout(() => setUltimoTraslado(null), 10000);
    return () => clearTimeout(t);
  }, [ultimoTraslado]);

  const abrirTraslado = useCallback((personas) => {
    if (!puedeEditar || !personas?.length) return;
    setTrasladoPersonas(personas);
  }, [puedeEditar]);

  const ejecutarTraslado = useCallback(async (personas, destino) => {
    const items = personas.filter(p => p.area !== destino).map(p => ({ emp: p, desde: p.area }));
    if (!items.length) return;
    for (const it of items) await cambiarArea(it.emp, destino, false);
    await recargarDatos();
    setTrasladosSesion(prev => {
      const n = { ...prev };
      items.forEach(({ emp, desde }) => {
        const origen = n[emp.id] ?? desde;
        if (origen === destino) delete n[emp.id]; else n[emp.id] = origen;
      });
      return n;
    });
    setSeleccionados(new Set());
    setUltimoTraslado({ items, destino });
    mostrarMensajeTemporal('success',
      items.length === 1 ? `${items[0].emp.nombre} trasladado a ${destino}` : `${items.length} personas trasladadas a ${destino}`, 3000);
  }, [cambiarArea, recargarDatos, mostrarMensajeTemporal]);

  const deshacerTraslado = useCallback(async () => {
    const u = ultimoTraslado;
    if (!u) return;
    setUltimoTraslado(null);
    for (const { emp, desde } of u.items) await cambiarArea({ ...emp, area: u.destino }, desde, false);
    await recargarDatos();
    setTrasladosSesion(prev => {
      const n = { ...prev };
      u.items.forEach(({ emp, desde }) => { if (n[emp.id] === desde) delete n[emp.id]; });
      return n;
    });
    mostrarMensajeTemporal('success', 'Traslado deshecho', 2500);
  }, [ultimoTraslado, cambiarArea, recargarDatos, mostrarMensajeTemporal]);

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

  // Que mostrar del guardado: discreto (ver services/useGuardadoVisible).
  const guardadoVisible = useGuardadoVisible();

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
    // Cada 30 s y solo con la pestana visible (antes cada 10 s siempre).
    const it = setInterval(() => { if (document.visibilityState === 'visible') verificar(); }, 30000);
    return () => { activo = false; clearInterval(it); };
  }, [esAdmin]);


  // Limpiar celdas modificadas después de guardar (via Apps Script)
  const limpiarCeldasModificadasPersistidas = useCallback(() => {
    if (!config.appsScriptUrl || !hojaSeleccionada) return;
    postToAppsScript(config.appsScriptUrl, {
      accion: 'limpiarCeldasModificadas', hoja: hojaSeleccionada
    }).catch(() => {});
  }, [config.appsScriptUrl, hojaSeleccionada]);

  const guardarCeldaConRegistro = useCallback(async (fila, dia, valor, sustento = null) => {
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
      // Con N° de oficio queda como CAMBIO_POR_OFICIO en el registro anual.
      origen: sustento?.documento ? 'cambioPorOficio' : 'modalCambioTurno',
      documento: sustento?.documento || '',
      motivo: sustento?.motivo || '',
      dni: sustento?.dni || '',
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
  }, [anioSeleccionado, areaEfectiva]);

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
    // Al ENTREGAR (jefe): avisar si quedan celdas en blanco; no bloquea.
    if (!esAdmin) {
      const vacias = celdasVaciasDelArea(personal, turnos, areaEfectiva, totalDiasMes, (e) => cambiosArea[e.id] || e.area);
      if (!(await confirmarIncompleto(vacias))) return;
    }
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
      setTurnosBackup(JSON.parse(JSON.stringify(turnos))); guardarRespaldoLocal();
      if (!esAdmin) {
        try { await marcarAreaComoFinalizada(); }
        catch (e) {
          console.error('Error al marcar area:', e);
          mostrarMensajeTemporal('error', 'Los turnos se guardaron, pero no se pudo cerrar el rol. Pulse Finalizar de nuevo.', 8000);
          return;
        }
      }
      setCeldasModificadas(new Map());
      limpiarCeldasModificadasPersistidas();
      if (!esAdmin) { setRolHabilitado(false); actualizarEstadoArea(areaEfectiva, true); }
      setRolGuardado(true);
      mostrarMensajeTemporal('success', 'Guardado exitoso. ' + (!esAdmin ? 'Rol bloqueado.' : ''), 6000);
    } catch { guardarRespaldoLocal(); mostrarMensajeTemporal('error', 'Error al guardar. Se guardo respaldo local.', 5000); }
    finally { setGuardando(false); }
  };

  const [confirmarIncompleto, avisoIncompleto] = useConfirmarRolIncompleto();

  // Borrador del mes (sugerencias por persona; solo celdas vacias).
  const [mostrarBorrador, setMostrarBorrador] = useState(false);
  const puedeBorrador = puedeEditar && !!areaEfectiva && areaEfectiva !== 'TODAS';
  const empDeBorrador = (p) => (p.dni && todoElPersonal.find(e => mismoDni(e.dni, p.dni))) || todoElPersonal.find(e => e.fila === p.fila);
  const aplicarBorrador = (personas) => {
    const cambios = [];
    personas.forEach((p) => {
      const emp = empDeBorrador(p);
      if (!emp) return;
      Object.entries(p.sugerencias || {}).forEach(([dia, codigo]) => {
        const d = Number(dia);
        if (!turnos[emp.id]?.[d]) cambios.push({ emp, d, codigo }); // nunca pisa lo ya cargado
      });
    });
    if (!cambios.length) { mostrarMensajeTemporal('error', 'No quedaban celdas vacías para aplicar', 3000); return; }
    setTurnos(prev => {
      const n = { ...prev };
      cambios.forEach(({ emp, d, codigo }) => { n[emp.id] = { ...(n[emp.id] || {}), [d]: codigo }; });
      return n;
    });
    cambios.forEach(({ emp, d, codigo }) => guardarCeldaInmediato(emp.fila, d, codigo));
    mostrarMensajeTemporal('success', `Borrador aplicado: ${cambios.length} celdas. Revise y ajuste antes de entregar.`, 6000);
  };
  const handleConfirmarVistaPrevia = async () => { setMostrarVistaPrevia(false); await handleGuardar(); };
  const handleFinalizar = async () => { if (esAdmin) { await handleGuardar(); return; } if (!window.confirm('Finalizar y guardar el rol? Una vez guardado no podra editarlo.')) return; await handleGuardar(); };
  const handleHabilitar = async () => {
    if (!esAdmin) { mostrarMensajeTemporal('error', 'Solo el administrador puede habilitar.'); return; }
    if (!window.confirm('Habilitar edicion?')) return;
    try {
      await desmarcarArea();
      setRolHabilitado(true); actualizarEstadoArea(areaEfectiva, false); setRolGuardado(false);
      mostrarMensajeTemporal('success', 'Rol habilitado para edicion');
    } catch (e) {
      console.error('Error al desmarcar area:', e);
      mostrarMensajeTemporal('error', 'No se pudo habilitar el rol. Intente de nuevo.');
    }
  };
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
      {cargando && <PantallaCarga mensaje={`Cargando el rol de ${MESES[mesSeleccionado - 1].toLowerCase()} ${anioSeleccionado}${areaEfectiva && areaEfectiva !== 'TODAS' ? ` · ${areaEfectiva}` : ''}…`} />}
      {errorCarga && !cargando && <div className="fixed inset-0 bg-white flex items-center justify-center z-50"><div className="text-center max-w-md p-8"><XCircle className="w-20 h-20 text-red-400 mx-auto mb-4" /><h3 className="text-xl font-bold text-gray-800 mb-2">Error al cargar datos</h3><p className="text-gray-600 mb-6">{errorCarga}</p><button onClick={recargarDatos} className="px-6 py-3 text-white rounded-xl font-bold" style={{backgroundColor:COLOR_PRIMARIO}}><RefreshCw className="w-5 h-5 inline mr-2"/>Reintentar</button></div></div>}

      <Encabezado
        esAdmin={esAdmin}
        esVisualizador={esVisualizador}
        vistaPropia={vistaPropia}
        onVistaChange={setVistaPropia}
        modoDireccion={modoDireccion}
        mostrarVistaSelector={esVisualizador}
        areaAsignada={(esAdmin || esVisualizador) ? areaSeleccionadaAdmin : (esJefe ? areaSeleccionadaJefe : areaAsignada)}
        responsable={responsable}
        personalLength={personal.length}
        rolHabilitado={rolHabilitadoVista}
        usuariosActivos={usuariosActivos}
        onFinalizar={handleFinalizar}
        onHabilitar={handleHabilitar}
        onGuardar={handleGuardar}
        onBorrador={puedeBorrador ? () => setMostrarBorrador(true) : null}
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
        onAreaChangeAdmin={(esAdmin || esVisualizador) ? handleAreaChangeAdmin : null}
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
        onTrasladarSeleccionados={puedeEditar ? () => abrirTraslado(personalFiltrado.filter(p => seleccionados.has(p.id))) : null}
        onAplicarPatronRotativo={puedeEditar ? aplicarPatronRotativo : null}
        onRegistrarDescanso={() => setModalDescansoAbierto(true)}
        onExoneracion={puedeDescansoMedico ? () => setModalExoneracionAbierto(true) : null}
        onReporteExoneraciones={(esAdmin || esJefe || esVisualizador) ? () => setReporteExoAbierto(true) : null}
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
      {areaEsConsulta && !vistaPropia && (
        <div className="px-4 py-2.5 text-center text-sm font-medium print:hidden bg-sky-50 text-sky-800 border-b border-sky-200 flex items-center justify-center gap-2">
          <Eye className="w-4 h-4 flex-shrink-0" />
          Solo consulta: puede ver el rol de {areaEfectiva}, pero no editarlo ni aprobar cambios.
        </div>
      )}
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

      {/* Quien edita: aviso si el mes esta lejos del actual (mes equivocado) */}
      {!esUsuario && !vistaPropia && !esVisualizador && (
        <AvisoMesLejano hoja={hojaSeleccionada} hojasDisponibles={hojasDisponibles}
          onIr={(h) => handleHojaChange({ target: { value: h } })} />
      )}
      <FranjaGuardiaWeb personal={todoElPersonal} turnos={turnos} mes={mesSeleccionado} anio={anioSeleccionado}
        personalAusencias={personalAusencias} verTodasAreas={!!esAdmin}
        areaInicial={areaEfectiva && areaEfectiva !== 'TODAS' ? areaEfectiva : ''}
        puedeReportes={(esAdmin || esJefe) && !esVisualizador} />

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
            onTrasladar={puedeEditar ? (emp) => abrirTraslado([emp]) : null}
            trasladados={trasladosSesion}
            mostrarAreaEnFila={new Set(personalFiltrado.map(p => cambiosArea[p.id] || p.area)).size > 1}
            onCeldaClick={puedeEditar ? handleCeldaClick : null}
            onCeldaKeyDown={puedeEditar ? handleKeyDownCelda : null}
            onLimpiarColumna={puedeEditar ? limpiarColumna : null}
            calcularComputo={calcularComputo}
            onCambioTurno={(emp)=>{if(puedeEditar){setTrabajadorSeleccionado(emp);setModalCambioAbierto(true);}}}
            mesSeleccionado={mesSeleccionado}
            anioSeleccionado={anioSeleccionado}
            areaAsignada={areaEfectiva}
            responsable={responsable}
            francosInvalidos={francosInvalidos}
            idsConFrancosInvalidos={idsConFrancosInvalidos}
            celdasModificadas={celdasModificadas}
            diasExonerados={diasExonerados}
            esUsuario={esUsuario}
            user={user}
            soloLectura={!puedeEditar}
          />
          </div>
        )}
      </div>

      {avisoIncompleto}
      <Diferido abierto={mostrarBorrador}>
        <ModalBorradorRol isOpen={mostrarBorrador} onClose={() => setMostrarBorrador(false)}
          hoja={hojaSeleccionada} area={areaEfectiva}
          turnosActuales={(p) => { const e = empDeBorrador(p); return e ? turnos[e.id] : {}; }}
          onAplicar={aplicarBorrador} />
      </Diferido>

      {/* Calculadora de turnos del mes con vacaciones (encima del indicador de guardado) */}
      <Diferido fallback={null}>
        <CalculadoraTurnos diasMesSugerido={totalDiasMes} claseBoton="bottom-16 right-4" clasePanel="bottom-32 sm:right-4" />
      </Diferido>

      {/* Estado de guardado: en silencio lo normal; solo se avisa si tarda o
          si el servidor no responde (los cambios nunca se pierden). */}
      {!esVisualizador && guardadoVisible.fase !== 'oculto' && (
        <div
          role="status"
          className={`fixed bottom-4 right-4 z-[150] px-3 py-1.5 rounded-full shadow-lg text-xs font-semibold flex items-center gap-1.5 ${
            guardadoVisible.fase === 'error'
              ? 'bg-amber-50 text-amber-800 border border-amber-200'
              : guardadoVisible.fase === 'guardando'
                ? 'bg-white text-gray-600 border border-gray-200'
                : 'bg-white text-emerald-700 border border-emerald-200'
          }`}
        >
          {guardadoVisible.fase === 'error' ? (
            <><AlertTriangle className="w-3.5 h-3.5" /> Sin conexión: sus cambios están a salvo y se enviarán solos
              <button onClick={() => colaGuardado.vaciar()} className="underline ml-1">Reintentar ya</button></>
          ) : guardadoVisible.fase === 'guardando' ? (
            <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Guardando…</>
          ) : (
            <><CheckCircle2 className="w-3.5 h-3.5" /> Guardado</>
          )}
        </div>
      )}

      <Diferido abierto={!!trasladoPersonas}>
        {trasladoPersonas && (
          <ModalTrasladoArea
            personas={trasladoPersonas}
            areas={todasLasAreas.filter(a => a !== 'TODAS')}
            onConfirmar={(destino) => ejecutarTraslado(trasladoPersonas, destino)}
            onClose={() => setTrasladoPersonas(null)}
          />
        )}
      </Diferido>

      {/* Deshacer el ultimo traslado (10 s) */}
      {ultimoTraslado && (
        <div className="fixed bottom-16 left-1/2 -translate-x-1/2 z-[160] print:hidden flex items-center gap-3 pl-4 pr-2 py-2 rounded-xl bg-gray-900 text-white shadow-2xl text-xs" role="status">
          <ArrowRightLeft className="w-4 h-4 text-emerald-400 flex-shrink-0" />
          <span className="max-w-[60vw] truncate">
            {ultimoTraslado.items.length === 1
              ? <><strong>{ultimoTraslado.items[0].emp.nombre}</strong> → {ultimoTraslado.destino}</>
              : <><strong>{ultimoTraslado.items.length} personas</strong> → {ultimoTraslado.destino}</>}
          </span>
          <button onClick={deshacerTraslado} className="flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold text-emerald-300 hover:bg-white/10 transition-colors">
            <Undo2 className="w-3.5 h-3.5" /> Deshacer
          </button>
          <button onClick={() => setUltimoTraslado(null)} aria-label="Cerrar" className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-white/10">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <Diferido abierto={modalCambioAbierto}>
        <ModalCambioTurno isOpen={modalCambioAbierto} onClose={() => setModalCambioAbierto(false)} trabajador={trabajadorSeleccionado} turnos={turnos} mes={mesSeleccionado} anio={anioSeleccionado} responsable={responsable} onRegistrarCambio={registrarCambioTurno} onGuardarCelda={guardarCeldaConRegistro} />
      </Diferido>
      <Diferido abierto={modalDescansoAbierto}>
        <ModalDescansoMedico isOpen={modalDescansoAbierto} onClose={() => setModalDescansoAbierto(false)} personal={personal} medicos={medicos} config={config} onGuardarDescanso={guardarDescansoMedico} onSuccess={mostrarToast} />
      </Diferido>
      <Diferido abierto={modalExoneracionAbierto}>
        <ModalExoneracion isOpen={modalExoneracionAbierto} onClose={() => setModalExoneracionAbierto(false)}
          personal={esAdmin ? personal.filter(p => !esSinServicio(p.area)) : personalFiltradoPorRol}
          anio={anioSeleccionado}
          onSuccess={(mensaje, tipo) => mostrarToast({ tipo, titulo: 'Exoneración', mensaje })} />
      </Diferido>
      <Diferido abierto={reporteExoAbierto}>
        <ReporteExoneraciones isOpen={reporteExoAbierto} onClose={() => setReporteExoAbierto(false)} anio={anioSeleccionado} />
      </Diferido>
      <ModalRegistroVacaciones isOpen={modalVacacionesAbierto} onClose={() => setModalVacacionesAbierto(false)} personal={personal} config={config} onGuardarVacaciones={guardarVacaciones} onSuccess={mostrarToast} />
      <Diferido abierto={modalHistorialAbierto}>
        <ModalHistorial isOpen={modalHistorialAbierto} onClose={() => setModalHistorialAbierto(false)} historialCambios={historialCambios} />
      </Diferido>

      <Diferido abierto={modalSolicitudAbierto}>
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
          companeros={todoElPersonal.filter(p => !esSinServicio(p.area))}
          turnosMap={turnos}
          turnosTexto={turnosTexto}
        />
      </Diferido>

      <Diferido abierto={mostrarImpresion}>
        <ImpresionRol isOpen={mostrarImpresion} onClose={() => setMostrarImpresion(false)} area={areaEfectiva} mes={mesSeleccionado} anio={anioSeleccionado} personal={personalFiltrado} turnos={turnos} responsable={responsable} totalDiasMes={totalDiasMes} />
      </Diferido>
      <Diferido abierto={mostrarPanelAdmin}>
        <PanelControlAdmin isOpen={mostrarPanelAdmin} onClose={() => setMostrarPanelAdmin(false)} areas={todasLasAreas} config={config} onActualizar={handleActualizarEstados} hojaSeleccionada={hojaSeleccionada} hojasDisponibles={hojasDisponibles} areaAdmin={areaAsignada} />
      </Diferido>
      <Diferido abierto={mostrarVistaPrevia}>
        <ModalVistaPrevia isOpen={mostrarVistaPrevia} onClose={() => setMostrarVistaPrevia(false)} onConfirmar={handleConfirmarVistaPrevia} area={areaEfectiva} responsable={responsable} mes={mesSeleccionado} anio={anioSeleccionado} personal={personalFiltrado} turnos={turnos} cambiosArea={cambiosArea} DIAS={DIAS} totalTurnos={totalTurnos} totalHoras={totalHorasRol} francosInvalidos={francosInvalidos} totalFrancosInvalidos={totalFrancosInvalidos} />
      </Diferido>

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