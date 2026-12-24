// src/pages/PanelOCR.jsx
// VERSION COMPLETA - CORREGIDO PARA EVITAR REMONTES DE MobileRolView
// CON BACKEND FASTAPI Y MODO PRUEBA COMO FALLBACK
// SOPORTE COMPLETO PARA TODOS LOS ROLES (Admin, Jefe Área, Jefe Departamento, Jefe División, Usuario)

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { CheckCircle2, Inbox, X } from 'lucide-react';
import Login from '../components/ocr/auth/Login';
import { normalizarUsuario, vistaGestionDireccion } from '../components/ocr/sesionRol';
import Diferido, { diferido, precargar } from '../components/ui/Diferido';
// Carga diferida: cada dispositivo descarga solo SU vista (movil o PC) y cada
// modal se descarga al abrirlo por primera vez.
const importarVistaPC = () => import('../components/ocr/PanelTrabajo');
const importarVistaMovil = () => import('../components/ocr/MobileRolView');
const PanelTrabajo = diferido(importarVistaPC);
const MobileRolView = diferido(importarVistaMovil);

const esDispositivoMovil = () => {
  if (typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod|Android|webOS|BlackBerry|Windows Phone/i.test(ua) || window.innerWidth < 768;
};
const ModalDescansoMedico = diferido(() => import('../components/ocr/ModalDescansoMedico'));
const ModalRegistroVacaciones = diferido(() => import('../components/ocr/ModalRegistroVacaciones'));
const ParteDiario = diferido(() => import('../components/ocr/ParteDiario'));
const ModalSolicitudCambioTurno = diferido(() => import('../components/ocr/ModalSolicitudCambioTurno'));
const PanelAdminUsuariosOCR = diferido(() => import('../components/ocr/admin/PanelAdminUsuariosOCR'));
const MesaDePartes = diferido(() => import('../components/mesapartes/MesaDePartes'));
const GuidedTour = diferido(() => import('../components/ocr/tour/GuidedTour'));
import { DEFAULT_GOOGLE_CONFIG, hojaDelMesActual, nombreHoja, mesActual as mesActualFn, anioActual as anioActualFn, initTurnosDinamicos, postToAppsScript, readSheet, getSheetMetadata, esSinServicio } from '../components/ocr/constantes';
import { apiClient } from '../components/ocr/services/apiClient';
import { authService } from '../components/ocr/services/authService';
import { shouldShowTour, resetTour } from '../components/ocr/tour/TourSteps';
import PantallaCarga from '../components/ui/PantallaCarga';
import { descansosService } from '../components/ocr/services/descansosService';
import { vacacionesService } from '../components/ocr/services/vacacionesService';
import { solicitudesService, claveVistas as claveVistasDe, tieneNovedad, soyParticipante } from '../components/ocr/services/solicitudesService';
import { invalidateTurnosCache } from '../components/ocr/services/turnosService';
import { colaGuardado } from '../components/ocr/services/colaGuardado';

const STORAGE_SESION = 'ocr_sesion_activa';

// Detectar si el backend está disponible
const BACKEND_DISPONIBLE = !!import.meta.env.VITE_API_URL;

function columnaLetra(numero) {
  let letra = '';
  let n = numero;
  while (n >= 0) {
    letra = String.fromCharCode(65 + (n % 26)) + letra;
    n = Math.floor(n / 26) - 1;
  }
  return letra;
}

// ============================================================
// LEER SESIÓN GUARDADA (sincrónico - para inicializar estado)
// ============================================================
const getStoredSession = () => {
  try {
    const token = localStorage.getItem('ocr_auth_token');
    const userData = localStorage.getItem('ocr_user_data');
    const session = sessionStorage.getItem(STORAGE_SESION);
    if (!token || !userData) return null;
    const guardado = JSON.parse(userData);
    if (!guardado || !guardado.nombre) return null;
    const user = guardado.roles && guardado.roles.length ? normalizarUsuario(guardado) : guardado;
    // Asegurar que los campos 'rol' y 'rol_principal' existan
    // El rol se recalcula SIEMPRE desde `roles` (normalizarUsuario): un rol
    // cacheado viejo no debe mandar.
    if (!Array.isArray(user.areas)) user.areas = user.area ? [user.area] : [];
    const sessionData = session ? JSON.parse(session) : null;
    return { user, sessionData };
  } catch {
    return null;
  }
};

const PanelOCRContent = () => {
  // ============================================================
  // ESTADO DE AUTENTICACIÓN - Inicializado desde localStorage
  // ============================================================
  const initialSession = getStoredSession();
  const [user, setUser] = useState(initialSession?.user || null);
  const [isAuthenticated, setIsAuthenticated] = useState(!!initialSession);
  const [loading, setLoading] = useState(false);
  const [isAdmin, setIsAdmin] = useState(initialSession?.user?.rol === 'admin');
  const [isJefe, setIsJefe] = useState(['jefe_area', 'jefe_departamento', 'jefe_division'].includes(initialSession?.user?.rol));
  const [isUsuario, setIsUsuario] = useState(initialSession?.user?.rol === 'usuario');
  // ============================================================

  const [pantalla, setPantalla] = useState('panel');
  const [areaSeleccionada, setAreaSeleccionada] = useState(
    initialSession?.sessionData?.area || initialSession?.user?.areas?.[0] || initialSession?.user?.area || null
  );
  const [responsable, setResponsable] = useState(initialSession?.user?.nombre || '');
  const [esAdmin, setEsAdmin] = useState(initialSession?.user?.rol === 'admin');
  const [esTramite, setEsTramite] = useState(!!initialSession?.user?.esTramite || initialSession?.user?.rol === 'tramite_documentario');
  const [esVisualizador, setEsVisualizador] = useState(initialSession?.user?.rol === 'visualizador');
  const [areas, setAreas] = useState([]);
  // Direccion: "gestion" = edita el rol de su area; si no, ve todas en lectura.
  const [modoGestionDir, setModoGestionDir] = useState(() => {
    try { return sessionStorage.getItem('ocr_modo_direccion') === 'gestion'; } catch { return false; }
  });
  const cambiarModoDireccion = useCallback((gestion) => {
    setModoGestionDir(gestion);
    try { sessionStorage.setItem('ocr_modo_direccion', gestion ? 'gestion' : 'lectura'); } catch { /* noop */ }
  }, []);
  const [todoElPersonal, setTodoElPersonal] = useState([]);
  const [hojasDisponibles, setHojasDisponibles] = useState([]);
  const [mostrarDescansoMedico, setMostrarDescansoMedico] = useState(false);
  const [mostrarVacaciones, setMostrarVacaciones] = useState(false);
  const [mostrarParteDiario, setMostrarParteDiario] = useState(false);
  const [medicosSistema, setMedicosSistema] = useState([]);
  const guardandoDescanso = useRef(false);
  const guardandoVacaciones = useRef(false);
  const [mostrarCambiosTurno, setMostrarCambiosTurno] = useState(false);
  const [pendingSolicitudesCount, setPendingSolicitudesCount] = useState(0);
  const [pendingMesaPartesCount, setPendingMesaPartesCount] = useState(0);
  const [solicitudAplicada, setSolicitudAplicada] = useState(false);

  // ============================================================
  // IMPORTANTE: INICIAR EN false - Solo se abre con el botón
  // ============================================================
  const [mostrarAdminUsuarios, setMostrarAdminUsuarios] = useState(false);
  const [mostrarMesaPartes, setMostrarMesaPartes] = useState(false);
  // ============================================================

  // ============================================================
  // TOUR GUIADO
  // ============================================================
  const [runTour, setRunTour] = useState(false);
  const tourInitialized = useRef(false);
  // ============================================================

  const config = DEFAULT_GOOGLE_CONFIG;
  const hojaActiva = hojaDelMesActual();

  const mesActivo = mesActualFn();
  const anioActivo = anioActualFn();

  // Se calcula desde el primer render: si empezaba en false, el celular
  // descargaba primero la vista de escritorio y luego la movil.
  const [isMobile, setIsMobile] = useState(esDispositivoMovil);

  // Mostrar modo al iniciar
  useEffect(() => {
    if (BACKEND_DISPONIBLE) {
      console.log('🚀 [OCR] Modo: BACKEND FASTAPI');
      console.log('🔗 [OCR] API URL:', import.meta.env.VITE_API_URL);
    } else {
      console.log('⚠️ [OCR] Modo: PRUEBA (sin backend)');
      console.log('💡 [OCR] Configura VITE_API_URL en .env para usar el backend real');
    }
  }, []);

  // ============================================================
  // VERIFICAR SESIÓN CON BACKEND (solo en background, no bloquea)
  // ============================================================
  useEffect(() => {
    const verificarToken = async () => {
      const storedToken = localStorage.getItem('ocr_auth_token');
      if (!storedToken) return;

      try {
        const result = await apiClient.get('/users/me', {}, { _skipAuthRedirect: true });
        if (result && result.roles) {
          const freshUser = normalizarUsuario({
            ...result,
            requiereCambio: result.requiere_cambio_password || false,
          });
          const maxRol = freshUser.rol_principal;
          localStorage.setItem('ocr_user_data', JSON.stringify(freshUser));
          setUser(freshUser);
          setIsAdmin(maxRol === 4);
          setIsJefe([1, 2, 3].includes(maxRol));
          setIsUsuario(maxRol === 0);
          setEsVisualizador(maxRol === 6);
          setEsTramite(!!freshUser.esTramite);
          // Cargar turnos dinámicos desde BD sheet (sesión restaurada)
          initTurnosDinamicos();
        }
      } catch (e) {
        // Flujo esperado cuando no hay sesión o el token expiró: no es error.
        if (e?.code === 'NOT_AUTHENTICATED') {
          // Si el token expiró, limpiar sesión para no quedar con datos viejos.
          const msg = String(e.message || '').toLowerCase();
          if (msg.includes('expirada') && !(await apiClient._sesionSigueValida())) {
            localStorage.removeItem('ocr_auth_token');
            localStorage.removeItem('ocr_user_data');
            window.location.href = '/';
          }
          return;
        }
        console.warn('Backend no disponible, usando datos locales:', e.message);
        if (String(e.message || '').toLowerCase().includes('expirada') && !(await apiClient._sesionSigueValida())) {
          localStorage.removeItem('ocr_auth_token');
          localStorage.removeItem('ocr_user_data');
          window.location.href = '/';
        }
      }
    };

    verificarToken();
  }, []);

  // ============================================================
  // TOUR GUIADO: Auto-iniciar si es primera vez del usuario
  // ============================================================
  useEffect(() => {
    if (user && isAuthenticated && !tourInitialized.current) {
      tourInitialized.current = true;
      const show = shouldShowTour(user);
      console.log('[Tour] user:', user?.rol, 'shouldShow:', show, 'userId:', user?.id || user?.usuario);
      // Pequena delay para que el DOM se renderice completamente
      // En el celular NO: la visita guiada recorre la pantalla de PC y en la
      // vista movil sus elementos no existen (pasaba a toda velocidad).
      const timer = setTimeout(() => {
        if (!esDispositivoMovil() && shouldShowTour(user)) {
          console.log('[Tour] Iniciando tour automatico');
          setRunTour(true);
        }
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, [user, isAuthenticated]);

  const handleRestartTour = useCallback(() => {
    resetTour(user);
    setRunTour(true);
  }, [user]);

  const handleTourComplete = useCallback(() => {
    setRunTour(false);
  }, []);
  // ============================================================

  // ============================================================
  // SOLICITUDES: Badge count loaded on-demand (no polling)
  // Loaded when modal opens, not in background.
  // This follows the mesa_de_partes pattern: no background auth calls.
  // ============================================================

  // ============================================================
  // POLLING: Contar notificaciones Mesa de Partes cada 60 segundos
  // ============================================================
  useEffect(() => {
    if (!isAuthenticated || !user) return;
    const userAreas = user?.areas_propias || user?.areas || (user?.area ? [user.area] : []);
    if (userAreas.length === 0) return;

    const contarMesaPartes = async () => {
      try {
        let total = 0;
        for (const area of userAreas) {
          try {
            const result = await apiClient.get(`/mesa-partes/bandeja?area=${encodeURIComponent(area)}`);
            const docs = result.documentos || [];
            for (const doc of docs) {
              const derivs = doc.derivaciones || [];
              for (const d of derivs) {
                if (d.estado === 'DERIVADO' && d.area_destino && d.area_destino.toUpperCase() === area.toUpperCase()) {
                  total++;
                }
              }
            }
          } catch { /* ignore per area */ }
        }
        setPendingMesaPartesCount(total);
      } catch { /* ignore */ }
    };

    contarMesaPartes();
    // Refrescar al volver a la pestaña + cada 90s si visible
    const handleVis = () => { if (document.visibilityState === 'visible') contarMesaPartes(); };
    document.addEventListener('visibilitychange', handleVis);
    const it = setInterval(() => {
      if (document.visibilityState === 'visible') contarMesaPartes();
    }, 90000);
    return () => {
      document.removeEventListener('visibilitychange', handleVis);
      clearInterval(it);
    };
  }, [isAuthenticated, user]);

  // ============================================================
  // HEARTBEAT — reportar actividad cada 30 segundos
  // ============================================================
  useEffect(() => {
    if (!isAuthenticated || !user) return;

    const enviarHeartbeat = async () => {
      try {
        // Area activa: sessionStorage se actualiza al cambiar de area (jefe/admin)
        let area = user?.area || user?.areas?.[0] || '';
        try {
          const ses = JSON.parse(sessionStorage.getItem(STORAGE_SESION) || '{}');
          if (ses.area) area = ses.area;
        } catch { /* sesion no disponible */ }
        const vista = pantalla || 'panel';
        await apiClient.sendHeartbeat(area, '', vista);
      } catch { /* ignore — si falla, el backend limpiara el heartbeat viejo */ }
    };

    // Enviar inmediatamente al entrar
    enviarHeartbeat();
    const it = setInterval(enviarHeartbeat, 30000);

    return () => clearInterval(it);
  }, [isAuthenticated, user, pantalla]);

  // ============================================================
  // FUNCIÓN: Login (backend real o modo prueba)
  // ============================================================
  const handleLogin = useCallback(async (usuario, password) => {
    setLoading(true);

    try {
      // Intentar login con el backend real
      if (BACKEND_DISPONIBLE) {
        const result = await authService.login(usuario, password);

        if (result.success) {
          const userData = result.usuario || result.user;

          // Rol de la vista calculado desde `roles` (incluye la potestad de lectura).
          const normalizedUser = normalizarUsuario({ ...userData, requiereCambio: false });
          const rp = normalizedUser.rol_principal;

          setUser(normalizedUser);
          setIsAuthenticated(true);
          setIsAdmin(rp === 4);
          setIsJefe([1, 2, 3].includes(rp));
          setIsUsuario(rp === 0);
          setResponsable(userData.nombre);
          setEsAdmin(rp === 4);
          setEsTramite(!!normalizedUser.esTramite);
          setEsVisualizador(rp === 6);

          if (normalizedUser.areas.length > 0) {
            setAreaSeleccionada(normalizedUser.areas[0]);
          }

          // GUARDAR en localStorage para persistir recarga
          localStorage.setItem('ocr_auth_token', result.token);
          localStorage.setItem('ocr_user_data', JSON.stringify(normalizedUser));

          // Cargar turnos dinámicos desde BD sheet (después del login)
          initTurnosDinamicos();

          setLoading(false);
          return true;
        } else {
          // Login fallido en backend real
          setLoading(false);
          return result.error || 'Credenciales invalidas';
        }
      }

      // Backend no disponible — mostrar error, NO dar acceso admin
      setLoading(false);
      return 'Servidor no disponible. Verifique su conexion e intente nuevamente.';
    } catch (err) {
      console.error('Error en login:', err);
      setLoading(false);
      return 'Error de conexion con el servidor.';
    }
  }, []);

  // ============================================================
  // FUNCIÓN: Logout - MEMOIZADA
  // ============================================================
  const handleLogout = useCallback(async () => {
    // Antes de borrar el token, terminar de enviar los turnos pendientes.
    if (colaGuardado.estado.pendientes > 0) {
      const ok = await colaGuardado.vaciar(20000);
      if (!ok && !window.confirm('Hay cambios del rol que aun no se confirmaron. Quedaran guardados en este equipo y se enviaran al volver a ingresar. Cerrar sesion igual?')) return;
    }
    // Intentar cerrar sesion en el backend PRIMERO (antes de borrar token)
    try {
      await apiClient.post('/auth/logout-public', {}, { _skipAuthRedirect: true }).catch(() => {});
    } catch {
      // Ignorar errores del backend
    }

    // Ahora si limpiar todo
    localStorage.removeItem('ocr_auth_token');
    localStorage.removeItem('ocr_user_data');
    sessionStorage.removeItem(STORAGE_SESION);
    apiClient.removeToken();

    // Reiniciar estado
    setUser(null);
    setIsAuthenticated(false);
    setIsAdmin(false);
    setIsJefe(false);
    setIsUsuario(false);
    setAreaSeleccionada(null);
    setResponsable('');
    setEsAdmin(false);
    setEsTramite(false);
    setPantalla('seleccion');
    setMostrarAdminUsuarios(false);
  }, []);

  // ============================================================
  // DETECTAR MÓVIL - MEMOIZADO
  // ============================================================
  useEffect(() => {
    const checkMobile = () => setIsMobile(esDispositivoMovil());
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Mientras se escribe la contraseña, se descarga en segundo plano la vista
  // de este dispositivo: al ingresar, el panel aparece al instante.
  useEffect(() => {
    if (isAuthenticated) return undefined;
    const precarga = () => precargar(isMobile ? importarVistaMovil : importarVistaPC);
    const id = window.requestIdleCallback ? window.requestIdleCallback(precarga, { timeout: 3000 }) : setTimeout(precarga, 1500);
    return () => (window.cancelIdleCallback ? window.cancelIdleCallback(id) : clearTimeout(id));
  }, [isAuthenticated, isMobile]);

  // ============================================================
  // GUARDAR SESIÓN
  // ============================================================
  useEffect(() => {
    if (pantalla === 'panel' && areaSeleccionada) {
      sessionStorage.setItem(STORAGE_SESION, JSON.stringify({
        area: areaSeleccionada,
        responsable,
        esAdmin,
        timestamp: Date.now()
      }));
    }
  }, [pantalla, areaSeleccionada, responsable, esAdmin]);

  // ============================================================
  // CARGAR DATOS INICIALES
  // ------------------------------------------------------------
  // Guardia: si no hay token, no dispares. Evita 403 "Not authenticated"
  // cuando el usuario aun no se logueo (consola limpia, sin red).
  // Se re-dispara al loguearse (dependencia [token]).
  // ============================================================
  const tokenSesion = apiClient.getToken();
  useEffect(() => {
    const token = tokenSesion;
    if (!token) return;

    let cancelled = false;

    // Antes se intentaba UNA sola vez: si Google fallaba justo al entrar, la
    // lista de areas quedaba vacia y el admin no podia entrar a otros roles
    // hasta recargar. Ahora se reintenta hasta tener datos.
    let timerReintento = null;
    let intento = 0;
    const ESPERAS = [2000, 4000, 8000, 15000, 30000];
    const reintentar = () => {
      if (cancelled) return;
      const espera = ESPERAS[Math.min(intento, ESPERAS.length - 1)];
      intento++;
      timerReintento = setTimeout(cargar, espera);
    };

    const cargar = async () => {
      try {
        const [hojas, rows] = await Promise.all([
          getSheetMetadata(),
          readSheet(hojaActiva, 'A:E')
        ]);

        if (cancelled) return;

        if (!Array.isArray(rows) || rows.length < 2) {
          console.warn('Lista de personal/areas vacia; se reintenta');
          reintentar();
          return;
        }

        setHojasDisponibles(hojas);

        setTodoElPersonal(rows.slice(1).map((r, i) => ({
          id: i + 1, fila: i + 2,
          dni: (r[0] || '').trim(), grado: (r[1] || '').trim(),
          nombre: (r[2] || '').trim(), area: (r[3] || '').trim()
        })).filter(p => !esSinServicio(p.area)));  // dados de baja: fuera de los listados

        const medicos = rows.slice(1)
          .filter(r => r[4] === 'TRUE' || r[4] === true)
          .map((r, i) => ({
            id: 'med-' + i,
            medico_dni: (r[0] || '').trim(),
            medico_nombre: (r[2] || '').trim(),
            nombre: (r[2] || '').trim(),
            grado: (r[1] || '').trim(),
            especialidad: 'Medicina General',
            area: (r[3] || '').trim()
          }));

        setMedicosSistema(medicos);

        setAreas([...new Set(rows.slice(1).map(r => r[3]).filter(Boolean))].sort());
      } catch (e) {
        if (cancelled) return;
        // "No autenticado" es flujo esperado si aún no hay sesión: no es error.
        if (e?.code === 'NOT_AUTHENTICATED') return;
        console.error('Error cargando datos (se reintenta):', e);
        reintentar();
      }
    };
    cargar();

    return () => { cancelled = true; if (timerReintento) clearTimeout(timerReintento); };
  }, [tokenSesion, hojaActiva]);

  // Un visualizador global no tiene areas asignadas: arrancar en la primera.
  useEffect(() => {
    if (esVisualizador && !areaSeleccionada && areas.length > 0) {
      setAreaSeleccionada(areas[0]);
    }
  }, [esVisualizador, areaSeleccionada, areas]);

  // ============================================================
  // HANDLERS MEMOIZADOS
  // ============================================================
  const handleSalir = useCallback(() => {
    handleLogout();
  }, [handleLogout]);

  const handleGuardarDescanso = useCallback(async (descanso) => {
    if (guardandoDescanso.current) return { success: false, error: 'Ya hay un registro en proceso' };
    guardandoDescanso.current = true;

    try {
      // Usar backend real si está disponible
      if (BACKEND_DISPONIBLE) {
        const result = await descansosService.registrarDescanso({
          usuario_id: descanso.personal_id || user?.id,
          fecha_inicio: descanso.fecha_inicio,
          fecha_fin: descanso.fecha_fin,
          codigo_cie10: descanso.codigo_cie10 || 'J06.9',
          diagnostico: descanso.diagnostico || 'Descanso médico',
          medico_tratante: descanso.medico_tratante || 'Médico tratante',
          registro: descanso.registro || 'N/A'
        });
        return result;
      }

      // Modo legacy: usar Google Sheets directamente
      const inicio = new Date(descanso.fecha_inicio + 'T00:00:00');
      const fin = new Date(descanso.fecha_fin + 'T00:00:00');
      const ultimoDia = fin > inicio ? new Date(fin) : new Date(inicio);
      if (fin > inicio) ultimoDia.setDate(ultimoDia.getDate() - 1);

      const diasPorMes = {};
      let d = new Date(inicio);
      while (d <= ultimoDia) {
        const key = `${d.getMonth()+1}-${d.getFullYear()}`;
        if (!diasPorMes[key]) diasPorMes[key] = { mes: d.getMonth()+1, anio: d.getFullYear(), dias: [] };
        diasPorMes[key].dias.push(d.getDate());
        d.setDate(d.getDate() + 1);
      }

      let total = 0;
      const hojasAfectadas = [];

      for (const grupo of Object.values(diasPorMes)) {
        const hoja = nombreHoja(grupo.mes, grupo.anio);
        if (!hojasDisponibles.includes(hoja)) continue;

        const rows = await readSheet(hoja, 'A:A');

        let fila = null;
        for (let i = 1; i < rows.length; i++) {
          if ((rows[i][0] || '').trim() === descanso.personal_dni) { fila = i + 1; break; }
        }
        if (!fila) continue;

        const dias = grupo.dias.sort((a, b) => a - b);
        const colInicio = columnaLetra(5 + dias[0] - 1);
        const valores = dias.map(() => 'DESCANSO MEDICO');

        await postToAppsScript(config.appsScriptUrl, { accion: 'guardarIndividual', hoja, fila, colInicio, valores });

        total += dias.length;
        hojasAfectadas.push(hoja);
      }

      if (total > 0) {
        await postToAppsScript(config.appsScriptUrl, {
          accion: 'registrarDescansoMedico',
          datos: { ...descanso, hojas_afectadas: hojasAfectadas.join(', '), total_dias_marcados: total, fecha_registro: new Date().toISOString() }
        });
      }

      return { success: true, totalDiasMarcados: total, mensaje: `Descanso medico registrado. ${total} dia(s) en ${hojasAfectadas.join(', ')}.` };
    } catch (error) {
      if (error?.code === 'NOT_AUTHENTICATED') {
        return { success: false, error: 'No autenticado', code: 'NOT_AUTHENTICATED' };
      }
      return { success: false, error: error.message };
    } finally {
      setTimeout(() => { guardandoDescanso.current = false; }, 3000);
    }
  }, [config, hojasDisponibles, user]);

  const handleGuardarVacaciones = useCallback(async (vacaciones) => {
    if (guardandoVacaciones.current) return;
    guardandoVacaciones.current = true;

    try {
      // Usar backend real si está disponible
      if (BACKEND_DISPONIBLE) {
        const result = await vacacionesService.registrarVacacion({
          usuario_id: vacaciones.personal_id || user?.id,
          fecha_inicio: vacaciones.fecha_inicio,
          fecha_fin: vacaciones.fecha_fin,
          tipo: vacaciones.tipo || 'V'
        });
        guardandoVacaciones.current = false;
        return result;
      }

      // Modo legacy: usar Google Sheets directamente
      const inicio = new Date(vacaciones.fecha_inicio + 'T00:00:00');
      const fin = new Date(vacaciones.fecha_fin + 'T00:00:00');
      const ultimoDia = fin > inicio ? new Date(fin) : new Date(inicio);
      if (fin > inicio) ultimoDia.setDate(ultimoDia.getDate() - 1);

      const diasPorMes = {};
      let d = new Date(inicio);
      while (d <= ultimoDia) {
        const key = `${d.getMonth()+1}-${d.getFullYear()}`;
        if (!diasPorMes[key]) diasPorMes[key] = { mes: d.getMonth()+1, anio: d.getFullYear(), dias: [] };
        diasPorMes[key].dias.push(d.getDate());
        d.setDate(d.getDate() + 1);
      }

      for (const grupo of Object.values(diasPorMes)) {
        const hoja = nombreHoja(grupo.mes, grupo.anio);
        if (!hojasDisponibles.includes(hoja)) continue;

        const rows = await readSheet(hoja, 'A:A');

        let fila = null;
        for (let i = 1; i < rows.length; i++) {
          if ((rows[i][0] || '').trim() === vacaciones.personal_dni) { fila = i + 1; break; }
        }
        if (!fila) continue;

        const dias = grupo.dias.sort((a, b) => a - b);
        const colInicio = columnaLetra(5 + dias[0] - 1);
        const valores = dias.map(() => 'VACACIONES');

        await postToAppsScript(config.appsScriptUrl, { accion: 'guardarIndividual', hoja, fila, colInicio, valores });
      }

      await postToAppsScript(config.appsScriptUrl, {
        accion: 'registrarVacaciones',
        datos: { ...vacaciones, fecha_registro: new Date().toISOString() }
      });

    } catch (error) {
      // "No autenticado" es flujo esperado si la sesión expiró: no es error.
      if (error?.code === 'NOT_AUTHENTICATED') return;
      console.error('Error al guardar vacaciones:', error);
    } finally {
      setTimeout(() => { guardandoVacaciones.current = false; }, 3000);
    }
  }, [config, hojasDisponibles, user]);

  // ============================================================
  // MEMOIZAR CALLBACKS PARA ABRIR MODALES
  // ============================================================
  // Contador de la bandeja de cambios de turno (badge en PC y en movil).
  // Suma dos cosas, para TODOS los roles:
  //  1) lo que me toca resolver ahora (jefe/admin en su paso de la cadena, o
  //     el companero que debe dar su conformidad a un intercambio);
  //  2) respuestas nuevas a MIS solicitudes (aprobada, pasa al siguiente
  //     jefe, desaprobada o vencida) que aun no vi.
  // Antes el jefe solo contaba (1): si el mismo pedia un cambio, nunca se
  // enteraba de la respuesta. Y las acciones propias (cancelar) contaban
  // como "nuevas".
  const porResolverRef = useRef(0);
  const contadorPrevioRef = useRef(null);
  const [avisoSolicitudes, setAvisoSolicitudes] = useState(null);
  const claveVistas = claveVistasDe(user);
  const respuestasRef = useRef(0);

  const refrescarContadorSolicitudes = useCallback(async () => {
    if (!user) return;
    try {
      // Una lectura fallida NO cuenta como "0": antes el numero se borraba con
      // cualquier corte y, al volver, el aviso emergente saltaba de nuevo.
      const [rB, rM, rR] = await Promise.allSettled([
        solicitudesService.getBandeja(),
        isAdmin ? null : solicitudesService.getMisSolicitudes(),
        isAdmin ? null : solicitudesService.getRevisadas(),
      ]);
      const val = (r) => r.value?.solicitudes || r.value?.data || [];
      let porResolver = porResolverRef.current;
      if (rB.status === 'fulfilled') {
        porResolver = val(rB).filter(s => s.estado === 'PENDIENTE').length;
        porResolverRef.current = porResolver;
      }

      let respuestas = respuestasRef.current;
      if (!isAdmin && rM.status === 'fulfilled') {
        // Primera vez: arrancar desde ahora para no marcar como "nuevas" las
        // respuestas historicas que el usuario ya conocia.
        const vistoRaw = localStorage.getItem(claveVistas);
        if (!vistoRaw) localStorage.setItem(claveVistas, new Date().toISOString());
        const vistoMs = vistoRaw ? new Date(vistoRaw).getTime() : Date.now();
        // Mis solicitudes + los intercambios donde soy el compañero (antes este
        // nunca se enteraba de si el jefe aprobaba o denegaba).
        const comoCompanero = rR.status === 'fulfilled' ? val(rR).filter(s => soyParticipante(s, user?.dni || user?.usuario)) : [];
        const ids = new Set();
        [...val(rM), ...comoCompanero].forEach(s => { if (tieneNovedad(s, vistoMs, user?.id)) ids.add(s.id); });
        respuestas = ids.size;
        respuestasRef.current = respuestas;
      }

      const total = porResolver + respuestas;
      setPendingSolicitudesCount(total);

      // Aviso emergente cuando llega algo nuevo (y al entrar, si hay pendientes).
      const previo = contadorPrevioRef.current;
      contadorPrevioRef.current = total;
      if ((previo === null && total > 0) || (previo !== null && total > previo)) {
        const partes = [];
        if (porResolver > 0) partes.push(`${porResolver} solicitud${porResolver !== 1 ? 'es' : ''} de cambio por revisar`);
        if (respuestas > 0) partes.push(`${respuestas} respuesta${respuestas !== 1 ? 's' : ''} a sus solicitudes`);
        setAvisoSolicitudes(`Tiene ${partes.join(' y ')}.`);
      }
    } catch { /* sin permiso o sin red: se conserva el valor previo */ }
  }, [isAdmin, user, claveVistas]);

  // El aviso se oculta solo a los 8 segundos.
  useEffect(() => {
    if (!avisoSolicitudes) return undefined;
    const t = setTimeout(() => setAvisoSolicitudes(null), 8000);
    return () => clearTimeout(t);
  }, [avisoSolicitudes]);

  // El numero tambien en la pestana del navegador: "(3) Roles de Servicio".
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\+?\)\s*/, '');
    document.title = pendingSolicitudesCount > 0 ? `(${pendingSolicitudesCount > 99 ? '99+' : pendingSolicitudesCount}) ${base}` : base;
  }, [pendingSolicitudesCount]);

  useEffect(() => { refrescarContadorSolicitudes(); }, [refrescarContadorSolicitudes]);

  // Polling: el badge se actualiza solo aunque otro usuario cree/responda.
  // Cada 30 s con la pestana visible (antes 60 s) y al volver a ella.
  useEffect(() => {
    if (!isAuthenticated) return;
    const tick = () => { if (document.visibilityState === 'visible') refrescarContadorSolicitudes(); };
    const it = setInterval(tick, 30000);
    const onVis = () => { if (document.visibilityState === 'visible') refrescarContadorSolicitudes(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(it); document.removeEventListener('visibilitychange', onVis); };
  }, [isAuthenticated, refrescarContadorSolicitudes]);

  // Al abrir la bandeja se marcan como vistas las RESPUESTAS; lo que aun
  // tiene que resolver sigue contando (antes el numero se borraba y volvia
  // a aparecer al minuto aunque no hubiera hecho nada).
  useEffect(() => {
    const marcarVistas = () => {
      localStorage.setItem(claveVistas, new Date().toISOString());
      respuestasRef.current = 0;
      setPendingSolicitudesCount(porResolverRef.current);
      contadorPrevioRef.current = porResolverRef.current;
      setAvisoSolicitudes(null);
    };
    window.addEventListener('solicitudes-bandeja-abierta', marcarVistas);
    return () => window.removeEventListener('solicitudes-bandeja-abierta', marcarVistas);
  }, [claveVistas]);

  // Sincronizacion entre pestanas: al aprobar/rechazar en otra, refrescar.
  useEffect(() => {
    let ch = null;
    try {
      ch = new BroadcastChannel('ocr_solicitudes');
      ch.onmessage = () => refrescarContadorSolicitudes();
    } catch { /* sin BroadcastChannel */ }
    return () => { try { ch?.close(); } catch { /* noop */ } };
  }, [refrescarContadorSolicitudes]);

  useEffect(() => {
    const handler = () => refrescarContadorSolicitudes();
    window.addEventListener('solicitud-aprobada', handler);
    return () => window.removeEventListener('solicitud-aprobada', handler);
  }, [refrescarContadorSolicitudes]);

  const abrirCambiosTurno = useCallback(async () => {
    setMostrarCambiosTurno(true);
    refrescarContadorSolicitudes();
  }, [refrescarContadorSolicitudes]);
  const abrirAdminUsuarios = useCallback(() => setMostrarAdminUsuarios(true), []);
  const cerrarAdminUsuarios = useCallback(() => setMostrarAdminUsuarios(false), []);
  const abrirMesaPartes = useCallback(() => setMostrarMesaPartes(true), []);
  const cerrarMesaPartes = useCallback(() => setMostrarMesaPartes(false), []);
  const cerrarDescansoMedico = useCallback(() => setMostrarDescansoMedico(false), []);
  const cerrarVacaciones = useCallback(() => setMostrarVacaciones(false), []);
  const cerrarParteDiario = useCallback(() => setMostrarParteDiario(false), []);
  const cerrarCambiosTurno = useCallback(() => {
    setMostrarCambiosTurno(false);
    refrescarContadorSolicitudes();
  }, [refrescarContadorSolicitudes]);

  // Callback when a solicitude is approved → refresh the grid
  const handleCambioAplicado = useCallback(() => {
    setSolicitudAplicada(true);
    // Invalidate turno cache so next load gets fresh data
    invalidateTurnosCache();
    initTurnosDinamicos();
    // Auto-hide notification after 5 seconds
    setTimeout(() => setSolicitudAplicada(false), 5000);
  }, []);

  // ============================================================
  // RENDERIZADO CONDICIONAL CON useMemo PARA EVITAR REMONTES
  // ============================================================
  const panelContent = useMemo(() => {
    // Direccion con area propia: puede pasar a editar SOLO el rol de esa area.
    const gestionDir = !!(user?.esDireccion && user.area_direccion && modoGestionDir);
    const userVista = gestionDir ? vistaGestionDireccion(user) : user;
    const modoDireccion = user?.esDireccion && user.area_direccion
      ? { gestion: gestionDir, area: user.area_direccion, onCambiar: cambiarModoDireccion }
      : null;
    const vistaKey = gestionDir ? 'dir-gestion' : 'normal';
    const flags = gestionDir
      ? { area: user.area_direccion, visual: false, jefe: true, usuario: false }
      : { area: areaSeleccionada, visual: esVisualizador, jefe: isJefe, usuario: isUsuario };
    if (isMobile) {
      return (
        <MobileRolView
          key={vistaKey}
          modoDireccion={modoDireccion}
          areaAsignada={flags.area}
          responsable={responsable}
          esAdmin={esAdmin}
          esVisualizador={flags.visual}
          onSalir={handleSalir}
          onAbrirCambiosTurno={abrirCambiosTurno}
          todasLasAreas={areas.filter(a => a !== 'TODAS')}
          esJefe={flags.jefe}
          esUsuario={flags.usuario}
          user={userVista}
          medicos={medicosSistema}
          pendingSolicitudesCount={pendingSolicitudesCount}
          pendingMesaPartesCount={pendingMesaPartesCount}
          esTramite={esTramite}
          onAbrirMesaPartes={abrirMesaPartes}
        />
      );
    }
    return (
      <PanelTrabajo
        key={vistaKey}
        modoDireccion={modoDireccion}
        areaAsignada={flags.area}
        responsable={responsable}
        esAdmin={esAdmin}
        esVisualizador={flags.visual}
        esTramite={esTramite}
        onSalir={handleSalir}
        todasLasAreas={areas.filter(a => a !== 'TODAS')}
        medicos={medicosSistema}
        onAbrirCambiosTurno={abrirCambiosTurno}
        onAbrirAdminUsuarios={abrirAdminUsuarios}
        onAbrirMesaPartes={abrirMesaPartes}
        onRestartTour={handleRestartTour}
        esJefe={flags.jefe}
        esUsuario={flags.usuario}
        user={userVista}
        pendingSolicitudesCount={pendingSolicitudesCount}
        pendingMesaPartesCount={pendingMesaPartesCount}
      />
    );
  }, [
    isMobile,
    areaSeleccionada,
    responsable,
    esAdmin,
    esVisualizador,
    esTramite,
    handleSalir,
    abrirCambiosTurno,
    areas,
    isJefe,
    isUsuario,
    user,
    medicosSistema,
    pendingSolicitudesCount,
    pendingMesaPartesCount,
    abrirAdminUsuarios,
    abrirMesaPartes,
    handleRestartTour,
    modoGestionDir,
    cambiarModoDireccion,
  ]);

  // ============================================================
  // RENDER: Login o Panel según estado de autenticación
  // ============================================================

  // Si está cargando
  if (loading) {
    return <PantallaCarga mensaje="Verificando sesión…" />;
  }

  // Si NO está autenticado, mostrar Login
  if (!isAuthenticated) {
    return <Login onSuccess={handleLogin} loading={loading} />;
  }

  // ============================================================
  // RENDER: Panel de Trabajo (Autenticado)
  // ============================================================
  return (
    <>
      {/* ============================================================
          PANEL PRINCIPAL - OPTIMIZADO CON useMemo
          ============================================================ */}
      <Diferido fallback={<PantallaCarga mensaje="Abriendo el sistema…" />}>
        {mostrarMesaPartes ? (
          <MesaDePartes
            onSalir={cerrarMesaPartes}
            esAdmin={esAdmin}
            esTramite={esTramite}
            user={user}
          />
        ) : panelContent}
      </Diferido>

      {/* ============================================================
          MODALES
          ============================================================ */}
      {avisoSolicitudes && (
        <div role="status" className="fixed top-4 right-4 z-[400] max-w-sm bg-white border border-emerald-200 shadow-xl rounded-xl px-4 py-3 flex items-start gap-3">
          <span className="mt-0.5 w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 grid place-items-center flex-shrink-0"><Inbox className="w-4 h-4" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-gray-800">Cambios de turno</p>
            <p className="text-[13px] text-gray-600 leading-snug">{avisoSolicitudes}</p>
            <button type="button" className="mt-1.5 text-[13px] font-semibold text-emerald-700 hover:underline"
              onClick={() => { setAvisoSolicitudes(null); window.dispatchEvent(new CustomEvent('abrir-bandeja-solicitudes')); }}>
              Ver bandeja
            </button>
          </div>
          <button type="button" aria-label="Cerrar aviso" onClick={() => setAvisoSolicitudes(null)} className="text-gray-400 hover:text-gray-600"><X className="w-4 h-4" /></button>
        </div>
      )}
      {solicitudAplicada && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[400] bg-emerald-500 text-white px-5 py-3 rounded-xl shadow-lg flex items-center gap-2 text-sm font-semibold animate-bounce">
          <CheckCircle2 className="w-4 h-4" /> Cambios aplicados al rol. La grilla se actualizara al recargar.
        </div>
      )}
      <Diferido abierto={mostrarDescansoMedico}>
        <ModalDescansoMedico
          isOpen={mostrarDescansoMedico}
          onClose={cerrarDescansoMedico}
          personal={todoElPersonal}
          medicos={medicosSistema}
          config={config}
          onGuardarDescanso={handleGuardarDescanso}
        />
      </Diferido>

      <Diferido abierto={mostrarVacaciones}>
        <ModalRegistroVacaciones
          isOpen={mostrarVacaciones}
          onClose={cerrarVacaciones}
          personal={todoElPersonal}
          config={config}
          onGuardarVacaciones={handleGuardarVacaciones}
        />
      </Diferido>

      <Diferido abierto={mostrarParteDiario}>
        <ParteDiario
          isOpen={mostrarParteDiario}
          onClose={cerrarParteDiario}
          areaAsignada={areaSeleccionada}
          todasLasAreas={areas.filter(a => a !== 'TODAS')}
        />
      </Diferido>

      <Diferido abierto={mostrarCambiosTurno}>
        <ModalSolicitudCambioTurno
          isOpen={mostrarCambiosTurno}
          onClose={cerrarCambiosTurno}
          config={config}
          hoja={hojaActiva}
          mes={mesActivo}
          anio={anioActivo}
          area={areaSeleccionada || 'SIN AREA'}
          userName={user?.nombre || 'ADMIN'}
          userRol={user?.rol_principal ?? (user?.roles?.length ? Math.max(...user.roles) : 0)}
          userAreas={
            (user?.areas?.length > 0) ? user.areas :
            (user?.area ? [user.area] :
              (isAdmin ? ['TODAS'] : []))
          }
          personal={todoElPersonal}
          onCambioAplicado={handleCambioAplicado}
        />
      </Diferido>

      <Diferido abierto={isAdmin && mostrarAdminUsuarios}>
        <PanelAdminUsuariosOCR isOpen onClose={cerrarAdminUsuarios} areasSistema={areas} />
      </Diferido>

      {/* Tour Guiado */}
      <Diferido abierto={runTour} fallback={null}>
        <GuidedTour user={user} run={runTour} onComplete={handleTourComplete} />
      </Diferido>
    </>
  );
};

// ============================================================
// Componente principal - MEMOIZADO PARA EVITAR RE-RENDER
// ============================================================
const PanelOCR = React.memo(() => {
  return <PanelOCRContent />;
});

export default PanelOCR;