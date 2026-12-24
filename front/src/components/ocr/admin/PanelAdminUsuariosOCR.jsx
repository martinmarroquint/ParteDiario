// src/components/ocr/admin/PanelAdminUsuariosOCR.jsx
// PANEL DE ADMINISTRACIÓN DE USUARIOS - VERSIÓN REAL
// Conecta con hoja PERSONAL y USUARIOS_OCR
// DISEÑO PROFESIONAL - MODAL FLOTANTE

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  X, Search, Loader2, UserPlus, RefreshCw, Shield, User, CheckCircle2, XCircle,
  Edit, Key, ChevronLeft, ChevronRight, AlertTriangle, Users, PlusCircle, Save,
  UserCog, Eye, EyeOff, MapPin, Pencil, UserMinus, RotateCcw, CalendarPlus,
  Check, Copy, Share2, MessageCircle, UserCheck, ChevronDown, Network, UtensilsCrossed,
} from 'lucide-react';
import { ROL_RANCHO } from '../sesionRol';
import { normDni, mismoDni } from '../services/rolMes';
import PanelEncargados from './PanelEncargados';
import PanelConductoRegular from './PanelConductoRegular';
import ModalBase, { claseInput, claseLabel, claseBotonPrimario, claseBotonSecundario, COLOR_MODAL } from '../../ui/ModalBase';
import apiClient from '../services/apiClient';
import { adminUsuariosService } from './adminUsuariosService';
import ModalResetPasswordOCR from './ModalResetPasswordOCR';
import { BannerPadron, ModalPersona, ModalPrepararAnio } from './GestionPersonal';
import { etiquetaHoja, iniciales } from '../constantes';

// ============================================================
// CONFIGURACION
// ============================================================

const ROLES_DISPONIBLES = [
  { value: 'admin', label: 'Administrador', nivel: 4, color: 'bg-amber-100 text-amber-700' },
  { value: 'tramite_documentario', label: 'Trámite Documentario', nivel: 5, color: 'bg-indigo-100 text-indigo-700' },
  { value: 'jefe_division', label: 'Jefe de División', nivel: 3, color: 'bg-purple-100 text-purple-700' },
  { value: 'jefe_departamento', label: 'Jefe de Departamento', nivel: 2, color: 'bg-blue-100 text-blue-700' },
  { value: 'jefe_area', label: 'Jefe de Área', nivel: 1, color: 'bg-emerald-100 text-emerald-700' },
  { value: 'visualizador', label: 'Visualizador (solo lectura)', nivel: 6, color: 'bg-sky-100 text-sky-700' },
  { value: 'direccion', label: 'Dirección', nivel: 7, color: 'bg-rose-100 text-rose-700' },
  { value: 'usuario', label: 'Usuario Base', nivel: 0, color: 'bg-gray-100 text-gray-600' }
];

// Roles que trabajan con una lista de areas asignadas.
const ROLES_CON_AREAS = ['jefe_area', 'jefe_departamento', 'jefe_division'];
const ROLES_JEFE = ['jefe_area', 'jefe_departamento', 'jefe_division'];
// Roles que pueden tener la potestad "ver otras areas (solo lectura)".
// Jefes: se guarda en areas_consulta. Usuario base / tramite: ademas llevan la
// marca 6 junto a su rol (vacio = todas las areas). Ya no es un rol aparte.
const ROLES_POTESTAD_LECTURA = ['usuario', 'tramite_documentario', ...ROLES_JEFE];
// "Visualizador" queda solo para mostrar cuentas antiguas; no se elige.
const ROLES_ELEGIBLES = ROLES_DISPONIBLES.filter(r => r.value !== 'visualizador');

const DESCRIPCION_ROL = {
  admin: 'Control total del sistema',
  tramite_documentario: 'Mesa de partes y documentos',
  jefe_division: 'Gestiona las áreas de su división',
  jefe_departamento: 'Gestiona las áreas de su departamento',
  jefe_area: 'Arma el rol de sus áreas',
  visualizador: 'Consulta sin modificar',
  direccion: 'Decide las solicitudes de todas las áreas (firma); ve el rol sin modificar',
  usuario: 'Ve su propio rol y pide cambios',
};

// Mapeo numérico→string: el backend guarda "1","2","3","4","5","0" en columna G
const ROL_NUM_A_STRING = {
  '4': 'admin', 'administrador': 'admin',
  '5': 'tramite_documentario', 'tramite': 'tramite_documentario',
  '3': 'jefe_division', 'division': 'jefe_division',
  '2': 'jefe_departamento', 'departamento': 'jefe_departamento', 'depto': 'jefe_departamento',
  '1': 'jefe_area', 'area': 'jefe_area',
  '6': 'visualizador', 'visor': 'visualizador', 'lector': 'visualizador',
  'viewer': 'visualizador', 'solo_lectura': 'visualizador',
  '7': 'direccion', 'dirección': 'direccion', 'director': 'direccion',
  '0': 'usuario', 'user': 'usuario',
};
const ROL_STRING_A_NUM = {};
Object.entries(ROL_NUM_A_STRING).forEach(([num, str]) => {
  if (str && !ROL_STRING_A_NUM[str]) ROL_STRING_A_NUM[str] = num;
});
// ============================================================

const PanelAdminUsuariosOCR = ({ isOpen, onClose, areasSistema = [] }) => {
  // ============================================================
  // ESTADO
  // ============================================================
  const [personal, setPersonal] = useState([]);
  const [usuarios, setUsuarios] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [filtroRol, setFiltroRol] = useState('');
  const [filtroArea, setFiltroArea] = useState('');
  const [pagina, setPagina] = useState(1);
  const [itemsPorPagina] = useState(20);
  // Escritorio: pestana, filtro por acceso y orden de la tabla.
  const [pestana, setPestana] = useState('personal');
  const [fichaId, setFichaId] = useState(null);
  const [filtroAcceso, setFiltroAcceso] = useState(''); // '' | con | sin | inactivos
  const [orden, setOrden] = useState({ campo: 'nombre', dir: 1 });
  const [mensaje, setMensaje] = useState(null);
  const [mensajeError, setMensajeError] = useState(null);
  const [passwordResetResult, setPasswordResetResult] = useState(null);
  
  // Modal para crear/editar usuario
  const [modalUsuario, setModalUsuario] = useState(null);
  const [formData, setFormData] = useState({
    nombre: '',
    usuario: '',
    password: '',
    rol: 'usuario',
    area: '',
    areas: [],  // Areas que gestiona (para jefe_area/depto/division)
    areasConsulta: [],  // Areas que solo puede ver (sin editar ni aprobar)
    verOtras: false,    // Potestad: ver otras areas en solo lectura
    verRancho: false,   // Potestad: ver la lista del rancho (marca 8)
    areaDireccion: '',  // Direccion: area cuyo rol edita (la suya)
    activo: true
  });
  const [mostrarPassword, setMostrarPassword] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [erroresForm, setErroresForm] = useState({});
  const [busquedaArea, setBusquedaArea] = useState('');
  const [busquedaConsulta, setBusquedaConsulta] = useState('');

  // Padron de personal (hoja PERSONAL)
  const [padronInfo, setPadronInfo] = useState({ inicializado: true, origen: '', hojas: [], hoja_actual: '' });
  const [modalPersona, setModalPersona] = useState(null); // { modo, persona }
  const [mostrarPrepararAnio, setMostrarPrepararAnio] = useState(false);
  const [mostrarBajas, setMostrarBajas] = useState(false);
  const [procesandoPersona, setProcesandoPersona] = useState(false);

  // Modal de reset password
  const [modalResetOpen, setModalResetOpen] = useState(false);
  const [usuarioResetSeleccionado, setUsuarioResetSeleccionado] = useState(null);
  // ============================================================

  // ============================================================
  // CARGAR DATOS — TODO POR EL BACKEND (sin exposicion de API key)
  // ============================================================
  const cargarDatos = useCallback(async () => {
    setCargando(true);
    setError('');
    setMensaje(null);

    try {
      // Personal desde el padron PERSONAL (o del mes actual si aun no existe)
      // y usuarios desde el backend.
      // allSettled: si falla el padron, la lista de USUARIOS igual se muestra
      // (antes un fallo del padron dejaba el panel sin usuarios y no se
      // podia cambiar usuario/contrasena).
      // El padron se reintenta una vez (Google a veces tarda en la red movil).
      const padronConReintento = () => apiClient.getPadron()
        .catch(() => new Promise(r => setTimeout(r, 1500)).then(() => apiClient.getPadron()));
      const [resPadron, resUsuarios] = await Promise.allSettled([
        padronConReintento(),
        adminUsuariosService.obtenerUsuarios(),
      ]);
      if (resUsuarios.status === 'rejected') throw resUsuarios.reason;
      const usuariosListRaw = resUsuarios.value || [];
      const padron = resPadron.status === 'fulfilled' ? (resPadron.value || {}) : {};
      if (resPadron.status === 'rejected') {
        setError(`No se pudo cargar el personal (${resPadron.reason?.message || 'error'}). Los usuarios si se cargaron; pulse actualizar para reintentar.`);
      }
      const personalList = padron.personal || [];
      setPadronInfo({
        inicializado: !!padron.inicializado,
        origen: padron.origen || '',
        hojas: padron.hojas || [],
        hoja_actual: padron.hoja_actual || '',
      });

      // Mapear usuarios al formato esperado por el panel
      const usuariosList = usuariosListRaw.map((u) => {
        const rolRaw = (u.roles && u.roles.length > 0) ? String(u.roles[0]) : '0';
        const primerRol = rolRaw.split(',')[0].trim();
        const rolStr = ROL_NUM_A_STRING[primerRol] || primerRol || 'usuario';
        const rolesNum = String((u.roles || []).join(',')).split(',').map(r => Number(String(r).trim())).filter(n => !Number.isNaN(n));
        const consultaU = Array.isArray(u.areas_consulta) ? u.areas_consulta : [];

        return {
          id: String(u.id),
          nombre: u.nombre || '',
          email: u.correo || '',
          usuario: u.usuario || '',
          password_hash: '',  // Never exposed by backend
          salt: '',           // Never exposed by backend
          rol: rolStr,
          roles: rolesNum,
          // Direccion que ademas edita el rol de su area (rol 1 + esa area).
          areaDireccion: rolStr === 'direccion' && rolesNum.some(r => r >= 1 && r <= 3) ? ((u.areas || [])[0] || '') : '',
          // Potestad de lectura: marca 6 junto a un rol base, o jefe con areas de consulta.
          verOtras: (rolesNum.includes(6) && rolStr !== 'visualizador' && rolStr !== 'direccion')
            || (ROLES_JEFE.includes(rolStr) && consultaU.length > 0),
          // Potestad de rancho: marca 8 junto a su rol.
          verRancho: rolesNum.includes(ROL_RANCHO),
          areas: Array.isArray(u.areas) ? u.areas : [],
          areas_consulta: Array.isArray(u.areas_consulta) ? u.areas_consulta : [],
          area: Array.isArray(u.areas) ? u.areas.join(',') : (u.areas || ''),
          fecha_creacion: u.creado_en || '',
          ultimo_acceso: '',
          intentos_fallidos: 0,
          bloqueado_hasta: '',
          activo: u.activo !== false,
          requiere_cambio: u.requiere_cambio_password || false
        };
      });

      setPersonal(personalList);
      setUsuarios(usuariosList);

    } catch (err) {
      setError(err.message || 'Error al cargar datos');
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      cargarDatos();
    }
  }, [isOpen, cargarDatos]);

  // ============================================================
  // COMBINAR DATOS (JOIN personal + usuarios)
  // ============================================================
  // El DNI es la llave (es el usuario de ingreso). El nombre solo se usa para
  // usuarios antiguos cuyo usuario no es un DNI del padron, y solo si hay UNA
  // persona y UN usuario con ese nombre: con homonimos se enlazaba la ficha
  // con la cuenta de otra persona.
  const buscarUsuario = useMemo(() => {
    const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
    // DNI sin ceros a la izquierda (rolMes.normDni): '02429638' = '2429638'.
    const porUsuario = new Map(usuarios.map(u => [normDni(u.usuario), u]));
    const dnisPadron = new Set(personal.map(p => normDni(p.dni)).filter(Boolean));
    const contar = (lista, clave) => lista.reduce((m, x) => { const k = clave(x); if (k) m.set(k, (m.get(k) || 0) + 1); return m; }, new Map());
    const nombresPadron = contar(personal, p => norm(p.nombre));
    // Candidatos por nombre: cuentas que no pertenecen (por DNI) a otra persona.
    const sinDniPadron = usuarios.filter(u => !dnisPadron.has(normDni(u.usuario)));
    const nombresUsuarios = contar(sinDniPadron, u => norm(u.nombre));
    const porNombre = new Map(sinDniPadron.map(u => [norm(u.nombre), u]));
    return (emp) => {
      const dni = normDni(emp.dni);
      if (dni && porUsuario.has(dni)) return porUsuario.get(dni);
      const n = norm(emp.nombre);
      if (!n || nombresPadron.get(n) !== 1 || nombresUsuarios.get(n) !== 1) return null;
      return porNombre.get(n) || null;
    };
  }, [personal, usuarios]);

  const personalConUsuario = useMemo(() => personal.map(emp => {
    const usuario = buscarUsuario(emp);
    return { ...emp, usuario, tieneUsuario: !!usuario };
  }), [personal, buscarUsuario]);

  const itemsFiltrados = useMemo(() => {
    let resultado = mostrarBajas
      ? personalConUsuario
      : personalConUsuario.filter(item => item.estado !== 'BAJA');

    if (busqueda.trim()) {
      const term = busqueda.toLowerCase().trim();
      resultado = resultado.filter(item =>
        item.nombre?.toLowerCase().includes(term) ||
        item.dni?.includes(term) ||
        item.grado?.toLowerCase().includes(term) ||
        item.area?.toLowerCase().includes(term) ||
        item.usuario?.usuario?.toLowerCase().includes(term)
      );
    }

    if (filtroRol) {
      resultado = resultado.filter(item =>
        item.usuario?.rol === filtroRol
      );
    }

    if (filtroArea) {
      resultado = resultado.filter(item =>
        item.area === filtroArea
      );
    }

    return resultado;
  }, [personalConUsuario, busqueda, filtroRol, filtroArea, mostrarBajas]);

  // Conteos por tipo de acceso (sobre los demas filtros) para la barra lateral.
  const conteoAcceso = useMemo(() => ({
    '': itemsFiltrados.length,
    con: itemsFiltrados.filter(i => i.tieneUsuario && i.usuario.activo).length,
    sin: itemsFiltrados.filter(i => !i.tieneUsuario && i.estado !== 'BAJA').length,
    inactivos: itemsFiltrados.filter(i => i.tieneUsuario && !i.usuario.activo).length,
  }), [itemsFiltrados]);

  const itemsVista = useMemo(() => {
    let r = itemsFiltrados;
    if (filtroAcceso === 'con') r = r.filter(i => i.tieneUsuario && i.usuario.activo);
    else if (filtroAcceso === 'sin') r = r.filter(i => !i.tieneUsuario && i.estado !== 'BAJA');
    else if (filtroAcceso === 'inactivos') r = r.filter(i => i.tieneUsuario && !i.usuario.activo);
    const clave = (i) => (orden.campo === 'area' ? (i.area || '')
      : orden.campo === 'acceso' ? (i.tieneUsuario ? (ROLES_DISPONIBLES.findIndex(x => x.value === i.usuario.rol) + 1) : 99)
        : (i.nombre || ''));
    return [...r].sort((a, b) => {
      const x = clave(a), y = clave(b);
      return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))) * orden.dir;
    });
  }, [itemsFiltrados, filtroAcceso, orden]);

  const fichaItem = useMemo(() => (fichaId == null ? null : personalConUsuario.find(i => i.id === fichaId) || null),
    [fichaId, personalConUsuario]);

  const itemsPaginados = useMemo(() => {
    const inicio = (pagina - 1) * itemsPorPagina;
    return itemsVista.slice(inicio, inicio + itemsPorPagina);
  }, [itemsVista, pagina, itemsPorPagina]);

  const estadisticas = useMemo(() => {
    const activosPadron = personal.filter(p => p.estado !== 'BAJA');
    const total = activosPadron.length;
    const conUsuario = activosPadron.filter(p => !!buscarUsuario(p)).length;
    const sinUsuario = total - conUsuario;
    
    const porRol = {};
    ROLES_DISPONIBLES.forEach(r => {
      porRol[r.value] = usuarios.filter(u => u.rol === r.value).length;
    });
    
    const activos = usuarios.filter(u => u.activo).length;
    const inactivos = usuarios.filter(u => !u.activo).length;
    
    return { total, conUsuario, sinUsuario, porRol, activos, inactivos };
  }, [personal, usuarios, buscarUsuario]);

  // Areas para asignar. Antes salian SOLO del padron: si su lectura fallaba
  // (comun en el celular) la lista quedaba vacia y no se podia asignar areas.
  // Ahora se unen el padron, las areas que ya conoce el sistema y las que ya
  // tienen asignadas los usuarios.
  const areasDisponibles = useMemo(() => {
    const todas = [
      ...personal.map(p => p.area),
      ...(areasSistema || []),
      ...usuarios.flatMap(u => [...(u.areas || []), ...(u.areas_consulta || [])]),
    ].map(a => String(a || '').trim()).filter(a => a && a !== 'TODAS');
    return [...new Set(todas)].sort((a, b) => a.localeCompare(b, 'es'));
  }, [personal, areasSistema, usuarios]);

  const gradosDisponibles = useMemo(() => {
    return [...new Set(personal.map(p => p.grado).filter(Boolean))].sort();
  }, [personal]);

  // ============================================================
  // PADRON: alta / edicion / baja / reactivacion
  // ============================================================
  const alGuardarPersona = (persona, { crearUsuario } = {}) => {
    const modo = modalPersona?.modo;
    setModalPersona(null);
    setMensaje({
      tipo: 'success',
      texto: modo === 'alta' ? `${persona.nombre} agregado al padrón y al rol`
        : modo === 'reactivar' ? `${persona.nombre} reactivado` : `Datos de ${persona.nombre} actualizados`,
    });
    setTimeout(() => setMensaje(null), 5000);
    cargarDatos();
    if (crearUsuario && !usuarios.some(u => mismoDni(u.usuario, persona.dni))) abrirCrearUsuario(persona);
  };

  const darDeBaja = async (item) => {
    const desde = padronInfo.hoja_actual;
    if (!window.confirm(`¿Dar de baja a ${item.nombre}?\n\nDesde ${etiquetaHoja(desde)} pasará a SIN_SERVICIO en el rol. Su historial no se borra.`)) return;
    setProcesandoPersona(true);
    setMensajeError(null);
    try {
      await apiClient.bajaPersonal({ dni: item.dni || '', nombre: item.nombre }, desde);
      if (item.usuario?.activo && window.confirm(`¿Desactivar también su usuario de acceso (${item.usuario.usuario})?`)) {
        await apiClient.toggleUser(parseInt(item.usuario.id));
      }
      setMensaje({ tipo: 'success', texto: `${item.nombre} dado de baja` });
      setTimeout(() => setMensaje(null), 5000);
      cargarDatos();
    } catch (err) {
      setMensajeError(err.message || 'No se pudo dar de baja');
    } finally {
      setProcesandoPersona(false);
    }
  };

  // ============================================================
  // FUNCIONES DE GESTIÓN DE USUARIOS
  // ============================================================
  
  const generarUsuario = (nombre) => {
    const partes = nombre.trim().split(' ');
    if (partes.length >= 2) {
      return (partes[0].toLowerCase() + partes[1].toLowerCase()).replace(/[^a-z]/g, '');
    }
    return nombre.toLowerCase().replace(/[^a-z]/g, '');
  };

  const generarPassword = () => {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*';
    let result = '';
    for (let i = 0; i < 10; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
  };

  const abrirCrearUsuario = (empleado) => {
    // El usuario de login es el DNI del empleado
    const usuarioBase = empleado.dni || generarUsuario(empleado.nombre);
    setFormData({
      nombre: empleado.nombre,
      usuario: usuarioBase,
      password: empleado.dni || generarPassword(),
      rol: 'usuario',
      area: empleado.area,
      areas: [empleado.area],  // Default: solo su area
      areasConsulta: [],
      verOtras: false,
      verRancho: false,
      activo: true
    });
    setModalUsuario({ empleado, accion: 'crear' });
    setMostrarPassword(false);
    setErroresForm({});
    setBusquedaArea('');
  };

  const abrirEditarUsuario = (empleado) => {
    const user = empleado.usuario;
    // Areas ASIGNADAS del usuario (no el area de trabajo del legajo).
    // Antes se partia de [empleado.area], lo que convertia el area de trabajo
    // en un area asignada y, con 0 areas, la guardaba como si se hubiera elegido.
    let areasArr = Array.isArray(user.areas) ? [...user.areas] : [];
    if (!areasArr.length && user.area) {
      try {
        if (String(user.area).startsWith('[')) {
          areasArr = JSON.parse(user.area);
        } else {
          areasArr = String(user.area).split(',').map(a => a.trim()).filter(Boolean);
        }
      } catch { areasArr = []; }
    }
    
    const consultaArr = Array.isArray(user.areas_consulta) ? [...user.areas_consulta] : [];
    // Un visualizador antiguo se muestra como Usuario Base con la potestad
    // encendida: sus areas pasan a ser las de consulta (vacio = todas).
    const eraVisualizador = user.rol === 'visualizador';
    setFormData({
      nombre: empleado.nombre,
      usuario: user.usuario,
      password: '',
      rol: eraVisualizador ? 'usuario' : user.rol,
      area: empleado.area,
      areas: eraVisualizador ? [empleado.area].filter(Boolean) : areasArr,
      areasConsulta: eraVisualizador ? areasArr : consultaArr,
      verOtras: eraVisualizador || !!user.verOtras,
      verRancho: !!user.verRancho,
      areaDireccion: user.areaDireccion || '',
      activo: user.activo
    });
    setBusquedaConsulta('');
    setModalUsuario({ empleado, accion: 'editar' });
    setMostrarPassword(false);
    setErroresForm({});
  };

  const validarForm = () => {
    const errors = {};
    if (!formData.usuario || formData.usuario.length < 3) {
      errors.usuario = 'El usuario debe tener al menos 3 caracteres';
    }
    if (modalUsuario.accion === 'crear' && (!formData.password || formData.password.length < 6)) {
      errors.password = 'La contraseña debe tener al menos 6 caracteres';
    }
    if (!formData.rol) {
      errors.rol = 'Seleccione un rol';
    }
    // Validar areas para jefe_area/depto/division
    if (['jefe_area', 'jefe_departamento', 'jefe_division'].includes(formData.rol)) {
      if (!formData.areas || formData.areas.length === 0) {
        errors.areas = 'Selecciona al menos un area que gestione';
      }
    }
    if (formData.verOtras && ROLES_JEFE.includes(formData.rol)
      && !(formData.areasConsulta || []).filter(a => !(formData.areas || []).includes(a)).length) {
      errors.consulta = 'Marca al menos un área para ver, o apaga el interruptor';
    }
    setErroresForm(errors);
    return Object.keys(errors).length === 0;
  };

  const guardarUsuario = async () => {
    if (!validarForm()) return;

    setGuardando(true);
    setMensajeError(null);

    try {
      // Mapear rol string a numerico para el backend
      const ROL_MAP = { admin: 4, tramite_documentario: 5, jefe_division: 3, jefe_departamento: 2, jefe_area: 1, visualizador: 6, direccion: 7, usuario: 0 };
      const rolNumerico = ROL_MAP[formData.rol] || 0;
      // Potestad "ver otras areas": areas de consulta (nunca una que ya gestiona).
      const conPotestad = formData.verOtras && ROLES_POTESTAD_LECTURA.includes(formData.rol);
      const areasConsulta = conPotestad
        ? (formData.areasConsulta || []).filter(a => !ROLES_JEFE.includes(formData.rol) || !(formData.areas || []).includes(a))
        : [];
      // Usuario base / tramite: la marca 6 activa la vista de lectura (sin
      // areas marcadas = todas). Los jefes ya tienen esa vista.
      // Direccion con area propia: ademas es jefe de esa area (edita solo su rol).
      const dirConArea = formData.rol === 'direccion' && !!formData.areaDireccion;
      const rolesBase = dirConArea ? [rolNumerico, 1]
        : (conPotestad && !ROLES_JEFE.includes(formData.rol) ? [rolNumerico, 6] : [rolNumerico]);
      // Rancho: marca 8 al final (el primero sigue siendo el rol). Admin ya lo ve.
      const roles = formData.verRancho && formData.rol !== 'admin' ? [...rolesBase, ROL_RANCHO] : rolesBase;
      const areasGuardar = dirConArea ? [formData.areaDireccion]
        : (['direccion', 'admin'].includes(formData.rol) ? [] : (formData.areas || []));

      if (modalUsuario.accion === 'crear') {
        const payload = {
          nombre: formData.nombre,
          usuario: formData.usuario,
          password: formData.password,
          correo: '',
          grado: modalUsuario.empleado?.grado || '',
          dni: formData.usuario,
          roles,
          areas: areasGuardar,
          areas_consulta: areasConsulta,
        };

        await apiClient.createUser(payload);
        // Mostrar las credenciales para entregarlas al usuario.
        setPasswordResetResult({
          titulo: 'Usuario creado',
          nombre: formData.nombre,
          usuario: formData.usuario,
          tempPassword: formData.password,
          rol: getRolLabel(formData.rol),
        });
      } else {
        const userId = parseInt(modalUsuario.empleado.usuario.id);
        const payload = {
          nombre: formData.nombre,
          correo: '',
          roles,
          areas: areasGuardar,
          areas_consulta: areasConsulta,
          activo: formData.activo,
        };

        await apiClient.updateUser(userId, payload);
      }

      setMensaje({
        tipo: 'success',
        texto: `Usuario ${modalUsuario.accion === 'crear' ? 'creado' : 'actualizado'} exitosamente`
      });

      setTimeout(() => setMensaje(null), 4000);
      
      setModalUsuario(null);
      cargarDatos();

    } catch (err) {
      setMensajeError(err.message || 'Error al guardar usuario');
    } finally {
      setGuardando(false);
    }
  };

  // Abre el modal bonito de reset password
  const resetearPassword = (empleado) => {
    if (!empleado?.usuario?.id) {
      setMensajeError('No se pudo identificar el usuario');
      return;
    }
    setUsuarioResetSeleccionado(empleado);
    setModalResetOpen(true);
  };

  // Handler que el modal llama al confirmar
  const guardarNuevaPassword = async (userId, newPassword) => {
    const data = await apiClient.resetUserPassword(userId, newPassword);
    setPasswordResetResult({
      titulo: 'Contraseña restablecida',
      rol: getRolLabel(usuarioResetSeleccionado?.usuario?.rol),
      nombre: usuarioResetSeleccionado?.nombre || '',
      usuario: usuarioResetSeleccionado?.usuario?.usuario || '',
      tempPassword: data?.temp_password || newPassword,
    });
    setModalResetOpen(false);
    setUsuarioResetSeleccionado(null);
    // Sin cargarDatos() → evita el refetch lento a Google Sheets
  };

  const toggleActivo = async (empleado) => {
    const nuevoEstado = !empleado.usuario.activo;
    const userId = parseInt(empleado.usuario.id);
    
    if (!window.confirm(`¿${nuevoEstado ? 'Activar' : 'Desactivar'} usuario ${empleado.nombre}?`)) {
      return;
    }

    setGuardando(true);

    try {
      await apiClient.toggleUser(userId);

      setMensaje({
        tipo: 'success',
        texto: `Usuario ${nuevoEstado ? 'activado' : 'desactivado'}`
      });

      setTimeout(() => setMensaje(null), 4000);
      cargarDatos();

    } catch (err) {
      setMensajeError(err.message || 'Error al cambiar estado');
    } finally {
      setGuardando(false);
    }
  };

  const getRolLabel = (rol) => {
    const found = ROLES_DISPONIBLES.find(r => r.value === rol);
    return found?.label || rol;
  };

  const getRolColor = (rol) => {
    const found = ROLES_DISPONIBLES.find(r => r.value === rol);
    return found?.color || 'bg-gray-100 text-gray-600';
  };

  // ============================================================
  // RENDER PRINCIPAL
  // ============================================================
  if (!isOpen) return null;

  const totalPaginas = Math.max(1, Math.ceil(itemsVista.length / itemsPorPagina));
  const hayFiltros = !!(busqueda || filtroRol || filtroArea);

  const areasDeUsuario = (item) => {
    if (!item.tieneUsuario || !ROLES_CON_AREAS.includes(item.usuario.rol)) return null;
    if (Array.isArray(item.usuario.areas) && item.usuario.areas.length) return item.usuario.areas;
    try {
      const a = item.usuario.area;
      if (!a) return [];
      return String(a).startsWith('[') ? JSON.parse(a) : String(a).split(',').map(x => x.trim()).filter(Boolean);
    } catch { return []; }
  };

  // Botones del padron (editar datos / baja / reactivar)
  const accionesPadron = (item, compacto = false) => {
    if (!padronInfo.inicializado) return null;
    const base = compacto
      ? 'w-10 h-10 grid place-items-center rounded-xl transition active:scale-90 disabled:opacity-40'
      : 'p-1.5 rounded-lg transition-colors disabled:opacity-40';
    if (item.estado === 'BAJA') {
      return (
        <button onClick={() => setModalPersona({ modo: 'reactivar', persona: item })} disabled={procesandoPersona}
          className={`${base} text-emerald-600 hover:bg-emerald-50`} title="Reactivar personal" aria-label="Reactivar personal">
          <RotateCcw className={compacto ? 'w-[18px] h-[18px]' : 'w-3.5 h-3.5'} />
        </button>
      );
    }
    return (
      <>
        <button onClick={() => setModalPersona({ modo: 'editar', persona: item })} disabled={procesandoPersona}
          className={`${base} text-slate-500 hover:bg-slate-100`} title="Editar datos del personal (grado, nombre, área, DNI)" aria-label="Editar datos del personal">
          <Pencil className={compacto ? 'w-[18px] h-[18px]' : 'w-3.5 h-3.5'} />
        </button>
        <button onClick={() => darDeBaja(item)} disabled={procesandoPersona}
          className={`${base} text-slate-500 hover:text-red-600 hover:bg-red-50`} title="Dar de baja" aria-label="Dar de baja">
          <UserMinus className={compacto ? 'w-[18px] h-[18px]' : 'w-3.5 h-3.5'} />
        </button>
      </>
    );
  };

  const paginacion = itemsVista.length > itemsPorPagina && (
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs text-slate-500">
        {((pagina - 1) * itemsPorPagina) + 1}–{Math.min(pagina * itemsPorPagina, itemsVista.length)} de {itemsVista.length}
      </span>
      <div className="flex items-center gap-1">
        <button onClick={() => setPagina(p => Math.max(1, p - 1))} disabled={pagina === 1} aria-label="Pagina anterior"
          className="w-10 h-10 grid place-items-center rounded-xl text-slate-600 hover:bg-slate-100 disabled:opacity-30"><ChevronLeft className="w-5 h-5" /></button>
        <span className="text-sm font-bold text-slate-700 px-2 tabular-nums">{pagina} / {totalPaginas}</span>
        <button onClick={() => setPagina(p => Math.min(totalPaginas, p + 1))} disabled={pagina === totalPaginas} aria-label="Pagina siguiente"
          className="w-10 h-10 grid place-items-center rounded-xl text-slate-600 hover:bg-slate-100 disabled:opacity-30"><ChevronRight className="w-5 h-5" /></button>
      </div>
    </div>
  );

  return (
    <>
      {/* PANEL PRINCIPAL: pantalla completa en celular, tarjeta grande en PC */}
      <ModalBase
        onClose={onClose}
        titulo="Usuarios y accesos"
        subtitulo={`${estadisticas.total} personas · ${estadisticas.conUsuario} con acceso · ${estadisticas.sinUsuario} sin acceso`}
        icono={Shield}
        ancho="sm:max-w-7xl"
        pantallaCompleta
        z="z-[400]"
        cuerpoClassName="p-0"
        fondoCuerpo="bg-slate-50"
        pie={pestana === 'personal' ? (paginacion || null) : null}
        accionesCabecera={(
          <button onClick={cargarDatos} disabled={cargando} aria-label="Recargar" title="Recargar"
            className="w-10 h-10 grid place-items-center rounded-full hover:bg-white/15 active:bg-white/25 disabled:opacity-50">
            <RefreshCw className={`w-5 h-5 ${cargando ? 'animate-spin' : ''}`} />
          </button>
        )}
      >
        {/* Pestanas */}
        <div className="sticky top-0 z-20 bg-white border-b border-slate-200 px-3 sm:px-6 flex gap-1" role="tablist">
          {[
            { k: 'personal', label: 'Personal y accesos', icono: Users },
            { k: 'conducto', label: 'Conducto regular', icono: Network },
            { k: 'encargados', label: 'Encargados temporales', icono: UserCheck },
          ].map(({ k, label, icono: I }) => (
            <button key={k} type="button" role="tab" aria-selected={pestana === k} onClick={() => setPestana(k)}
              className={`h-12 px-3 sm:px-4 flex items-center gap-2 text-[14px] font-bold border-b-2 -mb-px transition ${pestana === k ? 'border-emerald-600 text-emerald-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>
              <I className="w-4 h-4" /><span className="truncate">{label}</span>
            </button>
          ))}
        </div>

        {pestana === 'conducto' ? (
          <PanelConductoRegular onCambio={cargarDatos} />
        ) : pestana === 'encargados' ? (
          <PanelEncargados usuarios={usuarios} />
        ) : (
        <div className="md:flex md:items-start">
          {/* ---------- PC: barra lateral de filtros ---------- */}
          <aside className="hidden md:flex flex-col gap-5 w-72 flex-shrink-0 sticky top-12 self-start max-h-[calc(90vh-120px)] overflow-y-auto p-5 border-r border-slate-200 bg-white">
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input type="search" value={busqueda} onChange={e => { setBusqueda(e.target.value); setPagina(1); }}
                placeholder="Nombre, DNI, grado, usuario" className={`${claseInput} pl-10`} aria-label="Buscar personal" />
            </div>

            <div>
              <p className={claseLabel}>Acceso al sistema</p>
              <div className="space-y-0.5">
                {[['', 'Todos'], ['con', 'Con acceso activo'], ['sin', 'Sin acceso'], ['inactivos', 'Acceso desactivado']].map(([k, label]) => (
                  <button key={k || 'todos'} type="button" onClick={() => { setFiltroAcceso(k); setPagina(1); }}
                    className={`w-full h-9 px-3 rounded-lg flex items-center justify-between text-[13px] transition ${filtroAcceso === k ? 'bg-emerald-50 text-emerald-800 font-bold' : 'text-slate-600 hover:bg-slate-50'}`}>
                    {label}<span className="tabular-nums text-[12px] text-slate-400">{conteoAcceso[k]}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className={claseLabel}>Rol</p>
              <div className="space-y-0.5">
                <button type="button" onClick={() => { setFiltroRol(''); setPagina(1); }}
                  className={`w-full h-9 px-3 rounded-lg flex items-center text-[13px] ${!filtroRol ? 'bg-emerald-50 text-emerald-800 font-bold' : 'text-slate-600 hover:bg-slate-50'}`}>Todos los roles</button>
                {ROLES_DISPONIBLES.map(rol => (
                  <button key={rol.value} type="button" onClick={() => { setFiltroRol(filtroRol === rol.value ? '' : rol.value); setPagina(1); }}
                    className={`w-full h-9 px-3 rounded-lg flex items-center justify-between gap-2 text-[13px] ${filtroRol === rol.value ? 'bg-emerald-50 text-emerald-800 font-bold' : 'text-slate-600 hover:bg-slate-50'}`}>
                    <span className="truncate">{rol.label.replace(' (solo lectura)', '')}</span>
                    <span className="tabular-nums text-[12px] text-slate-400">{estadisticas.porRol[rol.value] || 0}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="pc-area" className={claseLabel}>Área</label>
              <select id="pc-area" value={filtroArea} onChange={e => { setFiltroArea(e.target.value); setPagina(1); }} className={claseInput}>
                <option value="">Todas las áreas</option>
                {areasDisponibles.map(area => <option key={area} value={area}>{area}</option>)}
              </select>
            </div>

            <label className="flex items-center gap-2.5 text-[13px] font-semibold text-slate-600 cursor-pointer">
              <input type="checkbox" checked={mostrarBajas} onChange={e => setMostrarBajas(e.target.checked)} className="w-4 h-4 rounded text-emerald-600" />
              Mostrar personal dado de baja
            </label>

            <div className="pt-4 border-t border-slate-100 space-y-2">
              <button onClick={() => setModalPersona({ modo: 'alta', persona: null })} disabled={!padronInfo.inicializado || cargando}
                className={`${claseBotonPrimario} w-full`} style={{ backgroundColor: COLOR_MODAL }}>
                <UserPlus className="w-4 h-4" /> Nuevo personal
              </button>
              <button onClick={() => setMostrarPrepararAnio(true)} disabled={!padronInfo.inicializado || cargando}
                className={`${claseBotonSecundario} w-full`}>
                <CalendarPlus className="w-4 h-4" /> Preparar año
              </button>
            </div>
          </aside>

          <section className="flex-1 min-w-0">
            {/* ---------- Celular: resumen y herramientas ---------- */}
            <div className="md:hidden">
              <div className="px-4 pt-3 pb-1 flex gap-2 overflow-x-auto scrollbar-none">
                {[
                  { k: 'total', icono: Users, label: 'Personal', valor: estadisticas.total, cls: 'text-slate-800' },
                  { k: 'con', icono: CheckCircle2, label: 'Con acceso', valor: estadisticas.conUsuario, cls: 'text-emerald-700' },
                  { k: 'sin', icono: UserPlus, label: 'Sin acceso', valor: estadisticas.sinUsuario, cls: 'text-amber-700' },
                ].map(({ k, icono: I, label, valor, cls }) => (
                  <div key={k} className="flex-shrink-0 min-w-[108px] bg-white rounded-2xl border border-slate-200 px-3 py-2.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 uppercase tracking-wide"><I className="w-3.5 h-3.5" />{label}</div>
                    <p className={`text-xl font-extrabold tabular-nums mt-0.5 ${cls}`}>{valor}</p>
                  </div>
                ))}
              </div>
              <div className="sticky top-12 z-10 bg-slate-50/95 backdrop-blur px-4 py-3 space-y-2 border-b border-slate-200">
                <div className="relative">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input type="search" value={busqueda} onChange={e => { setBusqueda(e.target.value); setPagina(1); }}
                    placeholder="Buscar nombre, DNI, grado, área o usuario" className={`${claseInput} pl-10 pr-10`} />
                  {busqueda && <button onClick={() => setBusqueda('')} aria-label="Limpiar busqueda" className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 grid place-items-center text-slate-400"><X className="w-4 h-4" /></button>}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select value={filtroRol} onChange={e => { setFiltroRol(e.target.value); setPagina(1); }} className={`${claseInput} truncate`} aria-label="Filtrar por rol">
                    <option value="">Todos los roles</option>
                    {ROLES_DISPONIBLES.map(rol => <option key={rol.value} value={rol.value}>{rol.label}</option>)}
                  </select>
                  <select value={filtroAcceso} onChange={e => { setFiltroAcceso(e.target.value); setPagina(1); }} className={`${claseInput} truncate`} aria-label="Filtrar por acceso">
                    <option value="">Todo acceso</option>
                    <option value="con">Con acceso</option>
                    <option value="sin">Sin acceso</option>
                    <option value="inactivos">Desactivados</option>
                  </select>
                </div>
                <div className="flex gap-2 overflow-x-auto scrollbar-none">
                  <button onClick={() => setMostrarBajas(v => !v)} aria-pressed={mostrarBajas}
                    className={`h-11 px-3.5 rounded-xl text-[13px] font-bold border flex-shrink-0 ${mostrarBajas ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'}`}>Ver bajas</button>
                  <button onClick={() => setModalPersona({ modo: 'alta', persona: null })} disabled={!padronInfo.inicializado || cargando}
                    className="h-11 px-3.5 rounded-xl text-white text-[13px] font-bold flex items-center gap-1.5 flex-shrink-0 disabled:opacity-40" style={{ backgroundColor: COLOR_MODAL }}>
                    <UserPlus className="w-4 h-4" /> Nuevo personal
                  </button>
                  <button onClick={() => setMostrarPrepararAnio(true)} disabled={!padronInfo.inicializado || cargando}
                    className="h-11 px-3.5 rounded-xl border border-emerald-200 text-emerald-700 bg-emerald-50 text-[13px] font-bold flex items-center gap-1.5 flex-shrink-0 disabled:opacity-40">
                    <CalendarPlus className="w-4 h-4" /> Preparar año
                  </button>
                </div>
              </div>
            </div>

            {!cargando && !padronInfo.inicializado && (
              <BannerPadron origen={padronInfo.origen} hojas={padronInfo.hojas} onCreado={cargarDatos} />
            )}

            {(mensaje || mensajeError || error) && (
              <div className="px-4 sm:px-6 pt-3 space-y-2" role="status" aria-live="polite">
                {mensaje && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm font-semibold text-emerald-800 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 flex-shrink-0" />{mensaje.texto}
                  </div>
                )}
                {(mensajeError || error) && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-sm font-semibold text-red-700 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                    <span className="flex-1">{mensajeError || error}</span>
                    {mensajeError && <button onClick={() => setMensajeError(null)} aria-label="Cerrar aviso" className="text-red-400"><X className="w-4 h-4" /></button>}
                  </div>
                )}
              </div>
            )}

            {/* PC: resultado y filtros activos */}
            <div className="hidden md:flex items-center gap-2 flex-wrap px-6 pt-5">
              <p className="text-[14px] font-bold text-slate-800 mr-1">{itemsVista.length} {itemsVista.length === 1 ? 'persona' : 'personas'}</p>
              {[
                busqueda && ['Búsqueda: ' + busqueda, () => setBusqueda('')],
                filtroAcceso && [{ con: 'Con acceso', sin: 'Sin acceso', inactivos: 'Desactivados' }[filtroAcceso], () => setFiltroAcceso('')],
                filtroRol && [getRolLabel(filtroRol), () => setFiltroRol('')],
                filtroArea && [filtroArea, () => setFiltroArea('')],
              ].filter(Boolean).map(([t, quitar]) => (
                <span key={t} className="h-7 pl-2.5 pr-1 rounded-full bg-white border border-slate-200 text-[12px] font-semibold text-slate-600 flex items-center gap-1">
                  {t}<button onClick={quitar} aria-label={`Quitar filtro ${t}`} className="w-5 h-5 grid place-items-center rounded-full hover:bg-slate-100"><X className="w-3 h-3" /></button>
                </span>
              ))}
            </div>

            <div className="p-4 sm:p-6">
              {cargando ? (
                <div className="space-y-2.5" aria-busy="true">
                  {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-[72px] rounded-2xl bg-white border border-slate-200 animate-pulse" />)}
                </div>
              ) : itemsPaginados.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <div className="w-16 h-16 rounded-3xl bg-white border border-slate-200 grid place-items-center mb-3"><Users className="w-8 h-8 text-slate-300" /></div>
                  <p className="text-base font-bold text-slate-700">Sin resultados</p>
                  <p className="text-sm text-slate-500 mt-1">{hayFiltros || filtroAcceso ? 'No hay resultados con los filtros aplicados.' : 'No hay personal registrado.'}</p>
                  {(hayFiltros || filtroAcceso) && (
                    <button onClick={() => { setBusqueda(''); setFiltroRol(''); setFiltroArea(''); setFiltroAcceso(''); }} className={`${claseBotonSecundario} mt-4`}>Quitar filtros</button>
                  )}
                </div>
              ) : (
                <>
                  {/* Celular: tarjetas */}
                  <ul className="md:hidden space-y-2.5">
                    {itemsPaginados.map(item => {
                      const tiene = item.tieneUsuario;
                      const areasU = areasDeUsuario(item);
                      return (
                        <li key={item.id} className={`bg-white rounded-2xl border border-slate-200 p-3 ${item.estado === 'BAJA' ? 'opacity-60' : ''}`}>
                          <div className="flex items-start gap-3">
                            <span className={`w-11 h-11 rounded-2xl grid place-items-center text-[13px] font-extrabold flex-shrink-0 ${tiene ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{iniciales(item.nombre)}</span>
                            <div className="min-w-0 flex-1 cursor-pointer" onClick={() => setFichaId(item.id)}>
                              <p className="text-[15px] font-bold text-slate-900 leading-tight">
                                {item.nombre}
                                {item.estado === 'BAJA' && <span className="ml-1.5 align-middle px-1.5 py-0.5 bg-red-100 text-red-700 rounded text-[10px] font-bold">BAJA</span>}
                              </p>
                              <p className="text-[13px] text-slate-500 mt-0.5 truncate">{item.grado || '—'} · {item.area || 'Sin área'}</p>
                              <p className="text-[12px] text-slate-400 font-mono mt-0.5">DNI {item.dni || '—'}</p>
                            </div>
                            <div className="flex -mr-1.5 -mt-1">{accionesPadron(item, true)}</div>
                          </div>
                          {tiene ? (
                            <>
                              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                                <span className="px-2 py-1 rounded-lg bg-slate-100 text-[12px] font-mono font-semibold text-slate-700">{item.usuario.usuario}</span>
                                <span className={`px-2 py-1 rounded-lg text-[11px] font-bold ${getRolColor(item.usuario.rol)}`}>{getRolLabel(item.usuario.rol)}</span>{item.usuario?.verOtras && <span className="ml-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-sky-50 text-sky-700" title="Puede ver otras áreas (solo lectura)"><Eye className="w-3 h-3" /> Ve otras áreas</span>}{item.usuario?.verRancho && <span className="ml-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-orange-50 text-orange-700" title="Puede ver la lista del rancho"><UtensilsCrossed className="w-3 h-3" /> Rancho</span>}
                                <span className={`px-2 py-1 rounded-lg text-[11px] font-bold ${item.usuario.activo ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>{item.usuario.activo ? 'Activo' : 'Inactivo'}</span>
                                {areasU && areasU.length > 0 && <span className="text-[11px] text-slate-500 truncate max-w-full">Gestiona: {areasU.join(', ')}</span>}
                              </div>
                              <div className="mt-3 grid grid-cols-3 gap-2">
                                <button onClick={() => abrirEditarUsuario(item)} className="h-10 rounded-xl bg-blue-50 text-blue-700 text-[12px] font-bold flex items-center justify-center gap-1.5"><Edit className="w-4 h-4" /> Editar</button>
                                <button onClick={() => resetearPassword(item)} className="h-10 rounded-xl bg-amber-50 text-amber-700 text-[12px] font-bold flex items-center justify-center gap-1.5"><Key className="w-4 h-4" /> Clave</button>
                                <button onClick={() => toggleActivo(item)} disabled={guardando}
                                  className={`h-10 rounded-xl text-[12px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 ${item.usuario.activo ? 'bg-red-50 text-red-600' : 'bg-emerald-50 text-emerald-700'}`}>
                                  {item.usuario.activo ? <><XCircle className="w-4 h-4" /> Desactivar</> : <><CheckCircle2 className="w-4 h-4" /> Activar</>}
                                </button>
                              </div>
                            </>
                          ) : item.estado !== 'BAJA' && (
                            <button onClick={() => abrirCrearUsuario(item)}
                              className="mt-3 w-full h-11 rounded-xl border-2 border-dashed border-emerald-300 bg-emerald-50/50 text-emerald-700 text-[13px] font-bold flex items-center justify-center gap-2">
                              <PlusCircle className="w-4 h-4" /> Dar acceso al sistema
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>

                  {/* PC: tabla. Toda la fila abre la ficha de la persona. */}
                  <div className="hidden md:block bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
                    <table className="w-full min-w-[720px]">
                      <thead className="bg-slate-50/80 border-b border-slate-200">
                        <tr>
                          {[['nombre', 'Persona'], ['area', 'Área'], ['acceso', 'Acceso al sistema']].map(([campo, t]) => (
                            <th key={campo} className="px-4 py-3 text-left">
                              <button type="button" onClick={() => setOrden(o => ({ campo, dir: o.campo === campo ? -o.dir : 1 }))}
                                className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-slate-500 hover:text-slate-800">
                                {t}{orden.campo === campo && <ChevronDown className={`w-3.5 h-3.5 ${orden.dir < 0 ? 'rotate-180' : ''}`} />}
                              </button>
                            </th>
                          ))}
                          <th className="w-[1%] px-4 py-3" aria-label="Acciones" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {itemsPaginados.map(item => {
                          const tiene = item.tieneUsuario;
                          const areasU = areasDeUsuario(item);
                          return (
                            <tr key={item.id} onClick={() => setFichaId(item.id)}
                              className={`cursor-pointer hover:bg-emerald-50/40 ${item.estado === 'BAJA' ? 'opacity-60' : ''}`}>
                              <td className="px-4 py-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  <span className={`w-10 h-10 rounded-xl grid place-items-center text-[12px] font-extrabold flex-shrink-0 ${tiene ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{iniciales(item.nombre)}</span>
                                  <div className="min-w-0">
                                    <p className="text-[14px] font-bold text-slate-900">
                                      {item.nombre}
                                      {item.estado === 'BAJA' && <span className="ml-1.5 align-middle px-1.5 py-0.5 bg-red-100 text-red-700 rounded text-[10px] font-bold">BAJA</span>}
                                    </p>
                                    <p className="text-[12px] text-slate-500">{item.grado || '—'} · <span className="font-mono">{item.dni || 'sin DNI'}</span></p>
                                  </div>
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                <p className="text-[13px] text-slate-700">{item.area || '—'}</p>
                                {areasU && areasU.length > 0 && <p className="text-[11px] text-emerald-700 line-clamp-1" title={areasU.join(', ')}>Gestiona: {areasU.join(', ')}</p>}
                              </td>
                              <td className="px-4 py-3">
                                {tiene ? (
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className={`w-2 h-2 rounded-full flex-shrink-0 ${item.usuario.activo ? 'bg-emerald-500' : 'bg-red-400'}`} />
                                    <span className="text-[13px] font-mono font-semibold text-slate-700">{item.usuario.usuario}</span>
                                    <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${getRolColor(item.usuario.rol)}`}>{getRolLabel(item.usuario.rol).replace(' (solo lectura)', '')}</span>{item.usuario?.verOtras && <span className="ml-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-sky-50 text-sky-700" title="Puede ver otras áreas (solo lectura)"><Eye className="w-3 h-3" /> Ve otras áreas</span>}{item.usuario?.verRancho && <span className="ml-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-orange-50 text-orange-700" title="Puede ver la lista del rancho"><UtensilsCrossed className="w-3 h-3" /> Rancho</span>}
                                    {!item.usuario.activo && <span className="text-[11px] font-bold text-red-600">Desactivado</span>}
                                  </div>
                                ) : <span className="text-[12px] text-slate-400">{item.estado === 'BAJA' ? '—' : 'Sin acceso'}</span>}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap text-right">
                                {!tiene && item.estado !== 'BAJA' ? (
                                  <button type="button" onClick={(e) => { e.stopPropagation(); abrirCrearUsuario(item); }}
                                    className="h-9 px-3 rounded-lg text-white text-[12px] font-bold inline-flex items-center gap-1.5" style={{ backgroundColor: COLOR_MODAL }}>
                                    <PlusCircle className="w-4 h-4" /> Dar acceso
                                  </button>
                                ) : (
                                  <button type="button" onClick={(e) => { e.stopPropagation(); setFichaId(item.id); }}
                                    className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-[12px] font-bold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5">
                                    Gestionar <ChevronRight className="w-4 h-4" />
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </section>
        </div>
        )}
      </ModalBase>


      {/* ============================================================
          FICHA DE LA PERSONA (escritorio y celular): todas las acciones
          ============================================================ */}
      {fichaItem && (
        <ModalBase
          onClose={() => setFichaId(null)}
          titulo={fichaItem.nombre}
          subtitulo={`${fichaItem.grado || 'Sin grado'} · DNI ${fichaItem.dni || '—'}`}
          icono={User}
          ancho="sm:max-w-lg"
          z="z-[450]"
        >
          <div className="space-y-4">
            <section className="rounded-2xl border border-slate-200 p-4">
              <div className="flex items-center justify-between gap-2 mb-2">
                <p className="text-[12px] font-bold uppercase tracking-wide text-slate-500">Datos del personal</p>
                <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${fichaItem.estado === 'BAJA' ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                  {fichaItem.estado === 'BAJA' ? 'De baja' : 'En servicio'}
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-2 text-[13px]">
                <div><dt className="text-slate-400 text-[11px]">Grado</dt><dd className="font-semibold text-slate-800">{fichaItem.grado || '—'}</dd></div>
                <div><dt className="text-slate-400 text-[11px]">DNI</dt><dd className="font-semibold text-slate-800 font-mono">{fichaItem.dni || '—'}</dd></div>
                <div className="col-span-2"><dt className="text-slate-400 text-[11px]">Área</dt><dd className="font-semibold text-slate-800">{fichaItem.area || '—'}</dd></div>
              </dl>
              {padronInfo.inicializado && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {fichaItem.estado === 'BAJA' ? (
                    <button type="button" onClick={() => setModalPersona({ modo: 'reactivar', persona: fichaItem })} disabled={procesandoPersona}
                      className={`${claseBotonSecundario} !h-10`}><RotateCcw className="w-4 h-4" /> Reactivar</button>
                  ) : (
                    <>
                      <button type="button" onClick={() => setModalPersona({ modo: 'editar', persona: fichaItem })} disabled={procesandoPersona}
                        className={`${claseBotonSecundario} !h-10`}><Pencil className="w-4 h-4" /> Editar datos</button>
                      <button type="button" onClick={() => darDeBaja(fichaItem)} disabled={procesandoPersona}
                        className={`${claseBotonSecundario} !h-10 !text-red-600`}><UserMinus className="w-4 h-4" /> Dar de baja</button>
                    </>
                  )}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 p-4">
              <p className="text-[12px] font-bold uppercase tracking-wide text-slate-500 mb-2">Acceso al sistema</p>
              {fichaItem.tieneUsuario ? (
                <>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`w-2.5 h-2.5 rounded-full ${fichaItem.usuario.activo ? 'bg-emerald-500' : 'bg-red-400'}`} />
                    <span className="text-[15px] font-mono font-bold text-slate-900">{fichaItem.usuario.usuario}</span>
                    <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${getRolColor(fichaItem.usuario.rol)}`}>{getRolLabel(fichaItem.usuario.rol)}</span>{fichaItem.usuario?.verOtras && <span className="ml-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-sky-50 text-sky-700" title="Puede ver otras áreas (solo lectura)"><Eye className="w-3 h-3" /> Ve otras áreas</span>}{fichaItem.usuario?.verRancho && <span className="ml-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-orange-50 text-orange-700" title="Puede ver la lista del rancho"><UtensilsCrossed className="w-3 h-3" /> Rancho</span>}
                    <span className={`text-[12px] font-bold ${fichaItem.usuario.activo ? 'text-emerald-700' : 'text-red-600'}`}>{fichaItem.usuario.activo ? 'Activo' : 'Desactivado'}</span>
                  </div>
                  {(() => {
                    const a = areasDeUsuario(fichaItem);
                    return a && a.length > 0 ? <p className="text-[13px] text-slate-600 mt-2"><span className="text-slate-400">Áreas:</span> {a.join(', ')}</p> : null;
                  })()}
                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button type="button" onClick={() => abrirEditarUsuario(fichaItem)} className={`${claseBotonSecundario} !h-11 !bg-blue-50 !text-blue-700`}><Edit className="w-4 h-4" /> Rol y áreas</button>
                    <button type="button" onClick={() => resetearPassword(fichaItem)} className={`${claseBotonSecundario} !h-11 !bg-amber-50 !text-amber-700`}><Key className="w-4 h-4" /> Contraseña</button>
                    <button type="button" onClick={() => toggleActivo(fichaItem)} disabled={guardando}
                      className={`${claseBotonSecundario} !h-11 ${fichaItem.usuario.activo ? '!bg-red-50 !text-red-600' : '!bg-emerald-50 !text-emerald-700'}`}>
                      {fichaItem.usuario.activo ? <><XCircle className="w-4 h-4" /> Desactivar</> : <><CheckCircle2 className="w-4 h-4" /> Activar</>}
                    </button>
                  </div>
                </>
              ) : fichaItem.estado === 'BAJA' ? (
                <p className="text-[13px] text-slate-500">Personal dado de baja: reactívelo para darle acceso.</p>
              ) : (
                <>
                  <p className="text-[13px] text-slate-500 mb-3">Esta persona todavía no puede ingresar al sistema.</p>
                  <button type="button" onClick={() => abrirCrearUsuario(fichaItem)} className={`${claseBotonPrimario} w-full`} style={{ backgroundColor: COLOR_MODAL }}>
                    <PlusCircle className="w-5 h-5" /> Dar acceso al sistema
                  </button>
                </>
              )}
            </section>
          </div>
        </ModalBase>
      )}

      {/* ============================================================
          MODAL: DAR / EDITAR ACCESO (credenciales)
          ============================================================ */}
      {modalUsuario && (
        <ModalBase
          onClose={() => setModalUsuario(null)}
          bloqueado={guardando}
          titulo={modalUsuario.accion === 'crear' ? 'Dar acceso al sistema' : 'Editar acceso'}
          subtitulo={formData.nombre}
          icono={UserCog}
          ancho="sm:max-w-lg"
          z="z-[500]"
          pie={(
            <div className="flex gap-2">
              <button type="button" onClick={() => setModalUsuario(null)} disabled={guardando} className={`${claseBotonSecundario} flex-1 sm:flex-none`}>Cancelar</button>
              <button type="button" onClick={guardarUsuario} disabled={guardando} className={`${claseBotonPrimario} flex-[2] sm:flex-none sm:ml-auto`} style={{ backgroundColor: COLOR_MODAL }}>
                {guardando
                  ? <><Loader2 className="w-4 h-4 animate-spin" /> Guardando...</>
                  : <><Save className="w-4 h-4" /> {modalUsuario.accion === 'crear' ? 'Crear acceso' : 'Guardar cambios'}</>}
              </button>
            </div>
          )}
        >
          <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); guardarUsuario(); }} autoComplete="off">
            {/* Persona */}
            <div className="flex items-center gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-100">
              <span className="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-700 grid place-items-center text-[13px] font-extrabold flex-shrink-0">{iniciales(formData.nombre)}</span>
              <div className="min-w-0">
                <p className="text-[15px] font-bold text-slate-900 leading-tight">{formData.nombre}</p>
                <p className="text-[13px] text-slate-500 flex items-center gap-1 mt-0.5 truncate"><MapPin className="w-3.5 h-3.5 flex-shrink-0" />{formData.area || 'Sin área'}</p>
              </div>
            </div>

            {/* Usuario */}
            <div>
              <label htmlFor="adm-usuario" className={claseLabel}>Usuario de ingreso <span className="text-red-500">*</span></label>
              <div className="relative">
                <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input id="adm-usuario" type="text" inputMode="text" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                  value={formData.usuario}
                  disabled={modalUsuario.accion !== 'crear'}
                  onChange={e => setFormData({ ...formData, usuario: e.target.value.toLowerCase().replace(/\s/g, '') })}
                  className={`${claseInput} pl-10 font-mono ${erroresForm.usuario ? 'border-red-300 focus:ring-red-500/20 focus:border-red-400' : ''}`}
                  placeholder="DNI o usuario" />
              </div>
              {erroresForm.usuario
                ? <p className="text-[13px] text-red-600 mt-1.5">{erroresForm.usuario}</p>
                : modalUsuario.accion === 'crear' && <p className="text-[12px] text-slate-400 mt-1.5">Por defecto es el DNI de la persona.</p>}
            </div>

            {/* Contraseña (solo al crear) */}
            {modalUsuario.accion === 'crear' && (
              <div>
                <label htmlFor="adm-password" className={claseLabel}>Contraseña inicial <span className="text-red-500">*</span></label>
                <div className="relative">
                  <Key className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input id="adm-password" type={mostrarPassword ? 'text' : 'password'} autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                    value={formData.password}
                    onChange={e => setFormData({ ...formData, password: e.target.value })}
                    className={`${claseInput} pl-10 pr-12 font-mono ${erroresForm.password ? 'border-red-300' : ''}`}
                    placeholder="Mínimo 6 caracteres" />
                  <button type="button" onClick={() => setMostrarPassword(!mostrarPassword)} aria-label={mostrarPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 grid place-items-center rounded-lg text-slate-400 hover:text-slate-600">
                    {mostrarPassword ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2 mt-2">
                  {erroresForm.password
                    ? <p className="text-[13px] text-red-600">{erroresForm.password}</p>
                    : <p className="text-[12px] text-slate-400">Deberá cambiarla en su primer ingreso.</p>}
                  <button type="button" onClick={() => { setFormData({ ...formData, password: generarPassword() }); setMostrarPassword(true); }}
                    className="h-9 px-3 rounded-lg bg-emerald-50 text-emerald-700 text-[12px] font-bold flex items-center gap-1.5 flex-shrink-0 active:scale-95">
                    <RefreshCw className="w-3.5 h-3.5" /> Generar segura
                  </button>
                </div>
              </div>
            )}

            {/* Rol */}
            <fieldset>
              <legend className={claseLabel}>Rol <span className="text-red-500">*</span></legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {ROLES_ELEGIBLES.map(rol => {
                  const activo = formData.rol === rol.value;
                  return (
                    <label key={rol.value}
                      className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition ${activo ? 'border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
                      <input type="radio" name="adm-rol" value={rol.value} checked={activo} className="sr-only"
                        onChange={() => setFormData(rol.value === 'usuario'
                          ? { ...formData, rol: rol.value, areas: [formData.area] }
                          : rol.value === 'direccion'
                            // Propone el area de la persona como la que edita.
                            ? { ...formData, rol: rol.value, areaDireccion: formData.areaDireccion || formData.area || '' }
                            : { ...formData, rol: rol.value })} />
                      <span className={`w-5 h-5 rounded-full border-2 grid place-items-center flex-shrink-0 ${activo ? 'border-emerald-600' : 'border-slate-300'}`}>
                        {activo && <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[14px] sm:text-[13px] font-bold text-slate-800 leading-tight">{rol.label}</span>
                        <span className="block text-[12px] sm:text-[11px] text-slate-500 leading-tight mt-0.5">{DESCRIPCION_ROL[rol.value]}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
              {erroresForm.rol && <p className="text-[13px] text-red-600 mt-1.5">{erroresForm.rol}</p>}
            </fieldset>

            {/* Areas (jefes: las que gestiona | visualizador: las que puede ver) */}
            {ROLES_CON_AREAS.includes(formData.rol) && (
              <div>
                <p className={claseLabel}>
                  {formData.rol === 'visualizador' ? 'Áreas que puede ver' : 'Áreas que gestiona'}
                  {formData.rol !== 'visualizador' && <span className="text-red-500"> *</span>}
                  <span className="normal-case font-semibold text-slate-400 tracking-normal"> · {formData.areas.length} elegida{formData.areas.length !== 1 ? 's' : ''}</span>
                </p>
                <div className="relative mb-2">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input type="search" value={busquedaArea} onChange={e => setBusquedaArea(e.target.value)} placeholder="Buscar área" className={`${claseInput} pl-10 bg-slate-50`} />
                </div>
                <div className="flex gap-2 mb-2">
                  <button type="button" className="h-9 px-3 rounded-lg bg-slate-100 text-slate-700 text-[12px] font-bold"
                    onClick={() => {
                      const filtradas = busquedaArea ? areasDisponibles.filter(a => a.toLowerCase().includes(busquedaArea.toLowerCase())) : areasDisponibles;
                      setFormData({ ...formData, areas: [...new Set([...formData.areas, ...filtradas])] });
                    }}>
                    Marcar {busquedaArea ? 'filtradas' : 'todas'}
                  </button>
                  <button type="button" className="h-9 px-3 rounded-lg bg-slate-100 text-red-600 text-[12px] font-bold"
                    onClick={() => {
                      if (busquedaArea) {
                        const filtradas = areasDisponibles.filter(a => a.toLowerCase().includes(busquedaArea.toLowerCase()));
                        setFormData({ ...formData, areas: formData.areas.filter(a => !filtradas.includes(a)) });
                      } else setFormData({ ...formData, areas: [] });
                    }}>
                    Quitar {busquedaArea ? 'filtradas' : 'todas'}
                  </button>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white max-h-60 overflow-y-auto divide-y divide-slate-100">
                  {areasDisponibles.filter(a => !busquedaArea || a.toLowerCase().includes(busquedaArea.toLowerCase())).length === 0 ? (
                    <p className="text-sm text-slate-400 text-center py-4">No se encontraron áreas</p>
                  ) : areasDisponibles
                    .filter(a => !busquedaArea || a.toLowerCase().includes(busquedaArea.toLowerCase()))
                    .map(area => {
                      const marcada = formData.areas.includes(area);
                      return (
                        <label key={area} className="flex items-center gap-3 px-3 min-h-[48px] cursor-pointer active:bg-slate-50">
                          <input type="checkbox" checked={marcada}
                            onChange={e => setFormData({ ...formData, areas: e.target.checked ? [...formData.areas, area] : formData.areas.filter(a => a !== area) })}
                            className="w-5 h-5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500" />
                          <span className={`text-[14px] sm:text-sm ${marcada ? 'font-bold text-slate-900' : 'text-slate-700'}`}>{area}</span>
                        </label>
                      );
                    })}
                </div>
                {formData.areas.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {formData.areas.map(area => (
                      <span key={area} className="pl-2.5 pr-1 h-8 bg-emerald-100 text-emerald-800 rounded-full text-[12px] font-bold flex items-center gap-1">
                        {area}
                        <button type="button" onClick={() => setFormData({ ...formData, areas: formData.areas.filter(a => a !== area) })} aria-label={`Quitar ${area}`}
                          className="w-6 h-6 grid place-items-center rounded-full hover:bg-emerald-200"><X className="w-3.5 h-3.5" /></button>
                      </span>
                    ))}
                  </div>
                )}
                {erroresForm.areas && <p className="text-[13px] text-red-600 mt-1.5">{erroresForm.areas}</p>}
                {formData.rol === 'visualizador' && formData.areas.length === 0 && (
                  <p className="text-[13px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mt-2">
                    Sin áreas marcadas: verá <strong>todas las áreas</strong> en solo lectura.
                  </p>
                )}
              </div>
            )}

            {/* Direccion: ve todas las areas por su cargo (no se elige) */}
            {formData.rol === 'direccion' && (
              <div className="flex items-start gap-3 p-3 rounded-xl border border-sky-300 bg-sky-50/60">
                <Eye className="w-5 h-5 text-sky-600 flex-shrink-0 mt-0.5" />
                <span className="min-w-0">
                  <span className="block text-[14px] font-bold text-slate-800">Ve todas las áreas</span>
                  <span className="block text-[12px] text-slate-500">Por su cargo ve el rol de todas las áreas en solo lectura y firma las solicitudes de cualquier área. No hace falta marcar nada.</span>
                </span>
              </div>
            )}
            {formData.rol === 'direccion' && (
              <div>
                <label htmlFor="adm-area-direccion" className={claseLabel}>Área cuyo rol edita (la de Dirección)</label>
                <select id="adm-area-direccion" value={formData.areaDireccion || ''}
                  onChange={e => setFormData({ ...formData, areaDireccion: e.target.value })}
                  className={claseInput}>
                  <option value="">Ninguna (solo visualiza)</option>
                  {areasDisponibles.map(a => <option key={a} value={a}>{a}</option>)}
                </select>
                <p className="text-[12px] text-slate-500 mt-1">Solo puede editar el rol de servicio de esta área. Las demás las ve en solo lectura.</p>
              </div>
            )}

            {/* Potestad: ver otras areas en solo lectura (cualquier rol salvo admin / Direccion) */}
            {ROLES_POTESTAD_LECTURA.includes(formData.rol) && (
              <label className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition ${formData.verOtras ? 'border-sky-400 bg-sky-50/60' : 'border-slate-200 bg-white'}`}>
                <input type="checkbox" checked={!!formData.verOtras} className="sr-only"
                  onChange={e => { setFormData({ ...formData, verOtras: e.target.checked }); setBusquedaConsulta(''); }} />
                <span className={`relative w-12 h-7 rounded-full transition-colors flex-shrink-0 ${formData.verOtras ? 'bg-sky-500' : 'bg-slate-300'}`}>
                  <span className={`absolute top-0.5 w-6 h-6 bg-white rounded-full shadow transition-all ${formData.verOtras ? 'left-[22px]' : 'left-0.5'}`} />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-[14px] font-bold text-slate-800"><Eye className="w-4 h-4 text-sky-600" /> Puede ver otras áreas</span>
                  <span className="block text-[12px] text-slate-500">Solo lectura: ve el rol de las áreas que marques, sin editarlas ni aprobar. Conserva su rol actual.</span>
                </span>
              </label>
            )}
            {ROLES_POTESTAD_LECTURA.includes(formData.rol) && formData.verOtras && (() => {
              const consulta = formData.areasConsulta || [];
              const esJefeForm = ROLES_JEFE.includes(formData.rol);
              const opciones = esJefeForm ? areasDisponibles.filter(a => !formData.areas.includes(a)) : areasDisponibles;
              const visibles = opciones.filter(a => !busquedaConsulta || a.toLowerCase().includes(busquedaConsulta.toLowerCase()));
              return (
                <div>
                  <p className={claseLabel}>
                    Áreas que puede ver
                    <span className="normal-case font-semibold text-slate-400 tracking-normal"> · {consulta.length} elegida{consulta.length !== 1 ? 's' : ''}</span>
                  </p>
                  {!esJefeForm && consulta.length === 0 && (
                    <p className="text-[13px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-2">
                      Sin áreas marcadas: verá <strong>todas las áreas</strong> en solo lectura.
                    </p>
                  )}
                  {erroresForm.consulta && <p className="text-[13px] text-red-600 mb-2">{erroresForm.consulta}</p>}
                  <div className="relative mb-2">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input type="search" value={busquedaConsulta} onChange={e => setBusquedaConsulta(e.target.value)} placeholder="Buscar área" className={`${claseInput} pl-10 bg-slate-50`} />
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white max-h-48 overflow-y-auto divide-y divide-slate-100">
                    {visibles.length === 0 ? (
                      <p className="text-sm text-slate-400 text-center py-4">No se encontraron áreas</p>
                    ) : visibles.map(area => {
                      const marcada = consulta.includes(area);
                      return (
                        <label key={area} className="flex items-center gap-3 px-3 min-h-[48px] cursor-pointer active:bg-slate-50">
                          <input type="checkbox" checked={marcada}
                            onChange={e => setFormData({ ...formData, areasConsulta: e.target.checked ? [...consulta, area] : consulta.filter(a => a !== area) })}
                            className="w-5 h-5 rounded border-slate-300 text-sky-600 focus:ring-sky-500" />
                          <span className={`text-[14px] sm:text-sm ${marcada ? 'font-bold text-slate-900' : 'text-slate-700'}`}>{area}</span>
                        </label>
                      );
                    })}
                  </div>
                  {consulta.filter(a => !esJefeForm || !formData.areas.includes(a)).length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {consulta.filter(a => !esJefeForm || !formData.areas.includes(a)).map(area => (
                        <span key={area} className="pl-2.5 pr-1 h-8 bg-sky-100 text-sky-800 rounded-full text-[12px] font-bold flex items-center gap-1">
                          {area}
                          <button type="button" onClick={() => setFormData({ ...formData, areasConsulta: consulta.filter(a => a !== area) })} aria-label={`Quitar ${area}`}
                            className="w-6 h-6 grid place-items-center rounded-full hover:bg-sky-200"><X className="w-3.5 h-3.5" /></button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Potestad: ver la lista del rancho (admin ya la tiene) */}
            {formData.rol !== 'admin' && (
              <label className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition ${formData.verRancho ? 'border-orange-400 bg-orange-50/60' : 'border-slate-200 bg-white'}`}>
                <input type="checkbox" checked={!!formData.verRancho} className="sr-only"
                  onChange={e => setFormData({ ...formData, verRancho: e.target.checked })} />
                <span className={`relative w-12 h-7 rounded-full transition-colors flex-shrink-0 ${formData.verRancho ? 'bg-orange-500' : 'bg-slate-300'}`}>
                  <span className={`absolute top-0.5 w-6 h-6 bg-white rounded-full shadow transition-all ${formData.verRancho ? 'left-[22px]' : 'left-0.5'}`} />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-[14px] font-bold text-slate-800"><UtensilsCrossed className="w-4 h-4 text-orange-600" /> Puede ver la lista del rancho</span>
                  <span className="block text-[12px] text-slate-500">Ve y descarga la relación del rancho del día (en vivo · Excel). Conserva su rol actual.</span>
                </span>
              </label>
            )}

            {/* Activo (solo al editar) */}
            {modalUsuario.accion === 'editar' && (
              <label className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 cursor-pointer">
                <input type="checkbox" checked={formData.activo} onChange={e => setFormData({ ...formData, activo: e.target.checked })} className="sr-only peer" />
                <span className={`relative w-12 h-7 rounded-full transition-colors flex-shrink-0 ${formData.activo ? 'bg-emerald-500' : 'bg-slate-300'}`}>
                  <span className={`absolute top-0.5 w-6 h-6 bg-white rounded-full shadow transition-all ${formData.activo ? 'left-[22px]' : 'left-0.5'}`} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[14px] font-bold text-slate-800">{formData.activo ? 'Acceso activo' : 'Acceso desactivado'}</span>
                  <span className="block text-[12px] text-slate-500">{formData.activo ? 'Puede iniciar sesión' : 'No puede iniciar sesión'}</span>
                </span>
              </label>
            )}

            {mensajeError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2 text-sm text-red-700" role="alert">
                <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span className="font-semibold">{mensajeError}</span>
              </div>
            )}
            <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
          </form>
        </ModalBase>
      )}

      {modalPersona && (
        <ModalPersona
          modo={modalPersona.modo}
          persona={modalPersona.persona}
          areas={areasDisponibles}
          grados={gradosDisponibles}
          hojas={padronInfo.hojas}
          hojaActual={padronInfo.hoja_actual}
          onClose={() => setModalPersona(null)}
          onGuardado={alGuardarPersona}
        />
      )}

      {mostrarPrepararAnio && (
        <ModalPrepararAnio
          hojas={padronInfo.hojas}
          onClose={() => setMostrarPrepararAnio(false)}
          onGenerado={cargarDatos}
        />
      )}

      <ModalResetPasswordOCR
        isOpen={modalResetOpen}
        onClose={() => {
          setModalResetOpen(false);
          setUsuarioResetSeleccionado(null);
        }}
        onGuardar={guardarNuevaPassword}
        usuario={
          usuarioResetSeleccionado
            ? {
                id: parseInt(usuarioResetSeleccionado.usuario.id),
                nombre: usuarioResetSeleccionado.nombre,
                usuario: usuarioResetSeleccionado.usuario.usuario,
                dni: usuarioResetSeleccionado.dni,
                rol: usuarioResetSeleccionado.usuario.rol,
              }
            : null
        }
      />

      {/* ============================================================
          MODAL: CREDENCIALES PARA ENTREGAR (al crear o restablecer)
          ============================================================ */}
      {passwordResetResult && (
        <ModalCredenciales datos={passwordResetResult} onClose={() => setPasswordResetResult(null)} />
      )}
    </>
  );
};

// ============================================================
// CREDENCIALES: copiar, compartir o enviar por WhatsApp
// ============================================================
const copiarTexto = async (texto) => {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(texto); return true; }
  } catch { /* se intenta el metodo alterno */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = texto; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch { return false; }
};

const ModalCredenciales = ({ datos, onClose }) => {
  const [copiado, setCopiado] = useState('');
  const [verClave, setVerClave] = useState(true);
  const enlace = typeof window !== 'undefined' ? window.location.origin : '';
  const mensaje = [
    'Acceso al Rol de Servicio PNP',
    `Nombre: ${datos.nombre}`,
    `Usuario: ${datos.usuario}`,
    `Contraseña: ${datos.tempPassword}`,
    enlace ? `Ingreso: ${enlace}` : '',
    'Al ingresar por primera vez el sistema le pedirá cambiar la contraseña.',
  ].filter(Boolean).join('\n');

  const copiar = async (clave, texto) => {
    const ok = await copiarTexto(texto);
    setCopiado(ok ? clave : 'error');
    setTimeout(() => setCopiado(''), 1800);
  };
  const compartir = async () => {
    try { await navigator.share({ title: 'Acceso al Rol de Servicio', text: mensaje }); }
    catch { /* el usuario cancelo */ }
  };
  const puedeCompartir = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const Fila = ({ etiqueta, valor, clave, destacada = false, oculta = false }) => (
    <div className={`flex items-center gap-2 p-3 rounded-2xl border ${destacada ? 'bg-emerald-50 border-emerald-200' : 'bg-slate-50 border-slate-200'}`}>
      <div className="min-w-0 flex-1">
        <p className={`text-[11px] font-bold uppercase tracking-wide ${destacada ? 'text-emerald-700' : 'text-slate-500'}`}>{etiqueta}</p>
        <p className={`font-mono font-bold break-all select-all ${destacada ? 'text-xl text-emerald-900 tracking-wider' : 'text-[16px] text-slate-900'}`}>
          {oculta ? '•'.repeat(Math.min(12, valor.length)) : valor}
        </p>
      </div>
      {destacada && (
        <button type="button" onClick={() => setVerClave(v => !v)} aria-label={verClave ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          className="w-10 h-10 grid place-items-center rounded-xl text-emerald-700 hover:bg-emerald-100 flex-shrink-0">
          {verClave ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
        </button>
      )}
      <button type="button" onClick={() => copiar(clave, valor)} aria-label={`Copiar ${etiqueta.toLowerCase()}`}
        className={`h-10 px-3 rounded-xl text-[12px] font-bold flex items-center gap-1.5 flex-shrink-0 transition active:scale-95 ${copiado === clave ? 'bg-emerald-600 text-white' : 'bg-white border border-slate-200 text-slate-700'}`}>
        {copiado === clave ? <><Check className="w-4 h-4" /> Copiado</> : <><Copy className="w-4 h-4" /> Copiar</>}
      </button>
    </div>
  );

  return (
    <ModalBase
      onClose={onClose}
      titulo={datos.titulo || 'Credenciales de acceso'}
      subtitulo={datos.nombre}
      icono={Key}
      ancho="sm:max-w-md"
      z="z-[600]"
      cerrarConFondo={false}
      pie={(
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <a href={`https://wa.me/?text=${encodeURIComponent(mensaje)}`} target="_blank" rel="noopener noreferrer"
              className={`${claseBotonPrimario} bg-[#25D366]`}>
              <MessageCircle className="w-5 h-5" /> WhatsApp
            </a>
            {puedeCompartir ? (
              <button type="button" onClick={compartir} className={claseBotonSecundario}><Share2 className="w-5 h-5" /> Compartir</button>
            ) : (
              <button type="button" onClick={() => copiar('todo', mensaje)} className={claseBotonSecundario}>
                {copiado === 'todo' ? <><Check className="w-5 h-5" /> Copiado</> : <><Copy className="w-5 h-5" /> Copiar todo</>}
              </button>
            )}
          </div>
          <button type="button" onClick={onClose} className={`${claseBotonPrimario} w-full`} style={{ backgroundColor: COLOR_MODAL }}>
            <CheckCircle2 className="w-5 h-5" /> Listo, ya lo entregué
          </button>
        </div>
      )}
    >
      <div className="space-y-2.5">
        <Fila etiqueta="Usuario" valor={datos.usuario} clave="usuario" />
        <Fila etiqueta="Contraseña" valor={datos.tempPassword} clave="clave" destacada oculta={!verClave} />
        {datos.rol && <p className="text-[13px] text-slate-500 px-1">Rol: <strong className="text-slate-700">{datos.rol}</strong></p>}
        {puedeCompartir && (
          <button type="button" onClick={() => copiar('todo', mensaje)} className="w-full h-11 rounded-xl border border-dashed border-slate-300 text-[13px] font-bold text-slate-600 flex items-center justify-center gap-1.5">
            {copiado === 'todo' ? <><Check className="w-4 h-4" /> Mensaje copiado</> : <><Copy className="w-4 h-4" /> Copiar mensaje completo</>}
          </button>
        )}
        {copiado === 'error' && <p className="text-[13px] text-red-600 px-1">No se pudo copiar. Mantenga presionado el texto para copiarlo.</p>}
        <div className="flex items-start gap-2 p-3 rounded-2xl bg-amber-50 border border-amber-200 text-[13px] text-amber-900">
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>Entregue estos datos solo a la persona indicada. Al ingresar deberá cambiar la contraseña. Esta ventana no se vuelve a mostrar.</span>
        </div>
      </div>
    </ModalBase>
  );
};

export default PanelAdminUsuariosOCR;
