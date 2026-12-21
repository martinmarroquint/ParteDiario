// src/components/ocr/constantes.js
// Constantes compartidas para el sistema de Roles PNP
// ✅ TODAS las variables sensibles se leen del .env
// ✅ NO hay fallbacks en duro para claves o credenciales

import apiClient from './services/apiClient';
import { ahoraLima } from '../../utils/fechaLima';

export const COLOR_PRIMARIO = '#188C5D';

// ============================================
// COLORES DE PRESENCIA (burbujas de usuarios activos)
// ============================================
export const COLORES_PRESENCIA = [
  '#1a73e8', '#e8710a', '#0d652d', '#c5221f', '#9334e6',
  '#185abc', '#b06000', '#137333', '#a50e0e', '#7627bb',
  '#e37400', '#188038', '#d93025', '#7b1fa2', '#0277bd',
  '#388e3c', '#f57c00', '#d32f2f', '#512da8', '#0097a7',
];

// Color estable por usuario. Si el backend no envia `color`
// (versiones viejas), se calcula en el frontend para que las
// burbujas siempre sean visibles.
export const colorUsuario = (u) => {
  if (u?.color) return u.color;
  const id = u?.user_id ?? u?.id ?? 0;
  return COLORES_PRESENCIA[id % COLORES_PRESENCIA.length];
};

// Iniciales de 2 letras para avatares.
// Soporta formato "APELLIDOS, NOMBRES" y "NOMBRE APELLIDO".
// Ej: "CHAVEZ NUÑEZ, MARKO DELFORD" -> "MC"
export const iniciales = (nombre = '') => {
  const texto = String(nombre || '').trim();
  let primera = '';
  let segunda = '';
  if (texto.includes(',')) {
    const [apellidos, nombres] = texto.split(',');
    segunda = apellidos.trim().split(/\s+/).filter(Boolean)[0]?.[0] || '';
    primera = nombres.trim().split(/\s+/).filter(Boolean)[0]?.[0] || '';
  } else {
    const partes = texto.split(/\s+/).filter(Boolean);
    primera = partes[0]?.[0] || '';
    segunda = partes[1]?.[0] || partes[0]?.[1] || '';
  }
  return (primera + segunda).toUpperCase() || '?';
};

// ============================================
// CONSTANTES FIJAS (NO SENSIBLES)
// ============================================
export const HOJA_CAMBIOS = 'CAMBIOS';

// Respaldo local de los turnos. La FUENTE DE VERDAD es la pestana BD del libro
// de Google Sheets (columna A = texto exacto, B = horas), que llega por
// GET /roles/turnos. Esta copia solo se usa si el servidor no responde y
// aporta los colores; sus textos y horas deben ser iguales a BD.
export const TURNOS_BASE = Object.freeze([
  { codigo: 'M',   nombre: 'MAÑANA',                                    horas: 6,  color: '#C6F6D5', texto: '#22543D' },
  { codigo: 'T',   nombre: 'TARDE',                                     horas: 6,  color: '#FEFCBF', texto: '#744210' },
  { codigo: 'F',   nombre: 'FRANCO',                                    horas: 0,  color: '#FED7D7', texto: '#9B2C2C' },
  { codigo: 'MT',  nombre: '12 HRS M',                                  horas: 12, color: '#BEE3F8', texto: '#2A4365' },
  { codigo: 'N',   nombre: '12 HRS N',                                  horas: 12, color: '#C3D9FF', texto: '#1A365D' },
  { codigo: 'FE',  nombre: 'FERIADO',                                   horas: 0,  color: '#FED7D7', texto: '#44337A' },
  { codigo: 'V',   nombre: 'VACACIONES',                                horas: 0,  color: '#FF0000', texto: '#FFFFFF' },
  { codigo: 'FS',  nombre: 'FALTO AL SERVICIO',                         horas: 0,  color: '#FEEBC8', texto: '#7B341E' },
  { codigo: 'LG',  nombre: 'LICENCIA DE GRAVIDEZ',                      horas: 0,  color: '#FED7E2', texto: '#702459' },
  { codigo: 'DM',  nombre: 'DESCANSO MEDICO',                           horas: 0,  color: '#D08AFF', texto: '#FFFFFF' },
  { codigo: 'L12', nombre: 'LEY 12633',                                 horas: 0,  color: '#C6F6D5', texto: '#22543D' },
  { codigo: 'H',   nombre: 'HOSPITALIZADO',                             horas: 0,  color: '#FEEBC8', texto: '#7B341E' },
  { codigo: 'C',   nombre: 'COMISION',                                  horas: 0,  color: '#BEE3F8', texto: '#2A4365' },
  { codigo: 'PR',  nombre: 'PERMISO DE RADIACION',                      horas: 0,  color: '#E9D8FD', texto: '#44337A' },
  { codigo: 'AVC', nombre: 'ADAPTACION A LA VIDA CIVIL',                horas: 0,  color: '#FED7E2', texto: '#702459' },
  { codigo: 'LEGF',nombre: 'LICENCIA POR ENFERMEDA GRAVE DE FAMILIAR',  horas: 0,  color: '#FECACA', texto: '#991B1B' },
  { codigo: 'PCV', nombre: 'PERMISO A CUENTA DE VACACIONES',            horas: 0,  color: '#BEE3F8', texto: '#2A4365' },
  { codigo: 'RL',  nombre: 'REFERIDO A LIMA',                           horas: 0,  color: '#E9D8FD', texto: '#44337A' },
  { codigo: 'SL',  nombre: 'SOMETIDO A LEY',                            horas: 0,  color: '#FED7D7', texto: '#9B2C2C' },
  { codigo: '24',  nombre: '24 X 48',                                   horas: 24, color: '#C3D9FF', texto: '#1A365D' },
  { codigo: 'SC',  nombre: 'SERVICIO CONTINUO',                         horas: 24, color: '#FFD129', texto: '#22543D' },
  { codigo: 'EXT', nombre: 'EXTERNO',                                   horas: 0,  color: '#E2E8F0', texto: '#2D3748' },
  { codigo: '🎂', nombre: 'CUMPLEAÑOS 🥳🥳🥳🥳',                      horas: 6,  color: '#FFFFFF', texto: '#E53E3E' },
  { codigo: 'R',   nombre: 'RETEN',                                     horas: 6,  color: '#FEEBC8', texto: '#7B341E' },
  { codigo: 'S',   nombre: 'SERVICIO',                                  horas: 24, color: '#C3D9FF', texto: '#1A365D' },
  { codigo: 'M/N', nombre: 'MAÑANA - 12 HRS N',                         horas: 18, color: '#BEE3F8', texto: '#2A4365' },
  { codigo: 'T/N', nombre: 'TARDE - 12 HRS N',                          horas: 18, color: '#FEFCBF', texto: '#744210' },
  { codigo: 'ADM', nombre: 'ADMINISTRATIVO',                            horas: 8,  color: '#E2E8F0', texto: '#2D3748' },
  { codigo: 'LFC', nombre: 'LICENCIA POR FALLECIMIENTO DE CONYUGUE',    horas: 0,  color: '#FED7D7', texto: '#9B2C2C' },
  { codigo: 'PP',  nombre: 'PAPELETA DE PERMISO',                       horas: 0,  color: '#C6F6D5', texto: '#22543D' },
  { codigo: 'COU', nombre: 'CAMBIADO OTRA UNIDAD',                      horas: 0,  color: '#E2E8F0', texto: '#2D3748' },
  { codigo: '24M', nombre: '24 HRS MTN',                                horas: 24, color: '#C3D9FF', texto: '#1A365D' },
  { codigo: 'LP',  nombre: 'LICENCIA POR PATERNIDAD',                   horas: 0,  color: '#BEE3F8', texto: '#2A4365' },
  { codigo: 'PD',  nombre: 'OFICIAL DE PERMANENCIA (DIURNO)',           horas: 12, color: '#C6F6D5', texto: '#22543D' },
  { codigo: 'PN',  nombre: 'OFICIAL DE PERMANENCIA (NOCTURNO)',         horas: 12, color: '#C3D9FF', texto: '#1A365D' },
  { codigo: 'PM',  nombre: 'OFICIAL DE PERMANENCIA (MAÑANA)',           horas: 6,  color: '#C6F6D5', texto: '#22543D' },
  { codigo: 'PT',  nombre: 'OFICIAL DE PERMANENCIA (TARDE)',            horas: 6,  color: '#FEFCBF', texto: '#744210' },
  { codigo: 'CD',  nombre: 'CLASE DE DIA',                              horas: 12, color: '#BEE3F8', texto: '#2A4365' },
].map(t => Object.freeze(t)));

// Turnos vigentes: arranca con el respaldo y se reemplaza con los del
// servidor en initTurnosDinamicos (se muta para que los imports lo vean).
export const TURNOS = TURNOS_BASE.map(t => ({ ...t }));

// Crear mapas para búsqueda rápida
export const TURNO_MAP = {};
TURNOS.forEach(t => { TURNO_MAP[t.codigo] = t; });

export const NOMBRE_A_CODIGO = {};
TURNOS.forEach(t => { NOMBRE_A_CODIGO[t.nombre] = t.codigo; });
// Los nombres del respaldo tambien se reconocen aunque la hoja BD use otra
// variante (p. ej. 'CUMPLEAÑOS 🥳' frente a 'CUMPLEAÑOS 🥳🥳🥳🥳').
const NOMBRES_RESPALDO = Object.fromEntries(TURNOS_BASE.map(t => [t.nombre, t.codigo]));

/**
 * Persona dada de baja o liberada de su area: en la hoja del mes figura con
 * area SIN_SERVICIO. No debe aparecer en ningun rol, parte ni listado.
 */
export const esSinServicio = (area) =>
  String(area || '').trim().toUpperCase().split(' ').join('_') === 'SIN_SERVICIO';

/** Texto de una celda de la hoja ("MAÑANA", "M", "🎂 CUMPLEAÑOS") -> codigo del turno. */
export const valorACodigo = (valor) => {
  const val = String(valor || '').trim();
  if (!val) return '';
  let codigo = TURNO_MAP[val] ? val : NOMBRE_A_CODIGO[val];
  if (!codigo) {
    const sinEmojis = val.replace(/🥳|🎂/g, '').trim().toUpperCase();
    if (sinEmojis.includes('CUMPLEAÑOS') || sinEmojis.includes('CUMPLEANOS')) codigo = '🎂';
  }
  return codigo || '';
};

/** Codigo del turno -> texto que se guarda en la hoja ('' borra). */
export const codigoATexto = (codigo) => (codigo ? (TURNO_MAP[codigo]?.nombre || codigo) : '');

/**
 * Update TURNOS from API data (called on app startup).
 * Mutates TURNO_MAP properties so all existing imports see the update.
 */
export async function initTurnosDinamicos() {
  try {
    const { loadTurnos } = await import('./services/turnosService.js');
    const turnos = await loadTurnos();

    if (turnos && turnos.length > 0) {
      // Clear and repopulate TURNOS array
      TURNOS.length = 0;
      turnos.forEach(t => TURNOS.push(t));

      // Clear and repopulate maps (mutate, don't reassign)
      Object.keys(TURNO_MAP).forEach(k => delete TURNO_MAP[k]);
      turnos.forEach(t => { TURNO_MAP[t.codigo] = t; });

      Object.keys(NOMBRE_A_CODIGO).forEach(k => delete NOMBRE_A_CODIGO[k]);
      Object.assign(NOMBRE_A_CODIGO, NOMBRES_RESPALDO);
      turnos.forEach(t => { NOMBRE_A_CODIGO[t.nombre] = t.codigo; });

      console.log(`Turnos cargados desde BD: ${turnos.length} turnos`);
    }
  } catch (e) {
    console.warn('No se pudieron cargar turnos dinámicos, usando fallback:', e);
  }
}

export const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];

// Años disponibles: dinamicos alrededor del año actual (sin hardcodear).
export const ANIOS = (() => {
  const actual = ahoraLima().getFullYear();
  return [actual - 1, actual, actual + 1, actual + 2];
})();

// ============================================================
// PESTANAS DE MES POR ANIO (misma regla en backend y Apps Script)
//   anio <= 2026 -> "NOVIEMBRE"   (pestanas existentes, no se renombran)
//   anio >= 2027 -> "ENERO 2027"
// ============================================================
export const ANIO_LEGADO = 2026;
const MESES_UPPER = MESES.map(m => m.toUpperCase());
export const MES_DE_HOJA = { ENERO:1, FEBRERO:2, MARZO:3, ABRIL:4, MAYO:5, JUNIO:6, JULIO:7, AGOSTO:8, SEPTIEMBRE:9, OCTUBRE:10, NOVIEMBRE:11, DICIEMBRE:12 };

/** (11, 2026) -> "NOVIEMBRE"; (1, 2027) -> "ENERO 2027". */
export const nombreHoja = (mes, anio) => {
  const base = MESES_UPPER[Number(mes) - 1];
  if (!base) return '';
  return Number(anio) <= ANIO_LEGADO ? base : `${base} ${Number(anio)}`;
};

/** "ENERO 2027" -> { mes: 1, anio: 2027 }; "NOVIEMBRE" -> { mes: 11, anio: 2026 }; otra -> null. */
export const parseHoja = (nombre) => {
  const m = String(nombre || '').trim().toUpperCase().match(/^([A-ZÁÉÍÓÚÑ]+)(?:\s+(\d{4}))?$/);
  if (!m || !MES_DE_HOJA[m[1]]) return null;
  const anio = m[2] ? Number(m[2]) : ANIO_LEGADO;
  if (m[2] && anio <= ANIO_LEGADO) return null;
  return { mes: MES_DE_HOJA[m[1]], anio };
};

export const esHojaMes = (nombre) => parseHoja(nombre) !== null;

/** Solo pestanas de mes, en orden cronologico (2026 antes que 2027). */
export const soloHojasMes = (hojas) => (hojas || [])
  .filter(esHojaMes)
  .sort((a, b) => { const x = parseHoja(a), y = parseHoja(b); return (x.anio - y.anio) || (x.mes - y.mes); });

export const mesDeHoja = (hoja) => parseHoja(hoja)?.mes || ahoraLima().getMonth() + 1;
export const anioDeHoja = (hoja) => parseHoja(hoja)?.anio || ahoraLima().getFullYear();

/** Texto para mostrar: "NOVIEMBRE" -> "NOVIEMBRE 2026" (sin ambiguedad entre anios). */
export const etiquetaHoja = (hoja) => {
  const p = parseHoja(hoja);
  return p ? `${MESES_UPPER[p.mes - 1]} ${p.anio}` : String(hoja || '');
};

// ------------------------------------------------------------
// NAVEGACION ENTRE MESES (solo por pestanas que EXISTEN en el libro)
// ------------------------------------------------------------
/** Anios con al menos una pestana: [2026, 2027]. */
export const aniosDeHojas = (hojas) => [...new Set(soloHojasMes(hojas).map(h => parseHoja(h).anio))];

/** Meses (1-12) que tienen pestana en ese anio. */
export const mesesDeAnio = (hojas, anio) => soloHojasMes(hojas)
  .map(parseHoja).filter(p => p.anio === Number(anio)).map(p => p.mes);

/** Pestana anterior (-1) o siguiente (+1) que exista; null si no hay. */
export const hojaVecina = (hojas, hoja, direccion) => {
  const lista = soloHojasMes(hojas);
  const actual = parseHoja(hoja);
  if (!actual) return null;
  const clave = (p) => p.anio * 100 + p.mes;
  const ref = clave(actual);
  const candidatas = lista.filter(h => direccion > 0 ? clave(parseHoja(h)) > ref : clave(parseHoja(h)) < ref);
  if (!candidatas.length) return null;
  return direccion > 0 ? candidatas[0] : candidatas[candidatas.length - 1];
};

/** Al cambiar de anio: el mismo mes si existe; si no, el primero disponible. */
/**
 * Pestana al cambiar de ANIO, en forma SECUENCIAL: hacia adelante cae en el
 * primer mes del anio (enero) y hacia atras en el ultimo (diciembre).
 * Antes se conservaba el mes: desde DICIEMBRE 2026, elegir 2027 llevaba a
 * DICIEMBRE 2027 y se llenaba el mes equivocado.
 * `anioDesde`: anio que se esta viendo (sin el, primer mes del anio).
 */
export const hojaParaAnio = (hojas, anio, anioDesde = null) => {
  const meses = mesesDeAnio(hojas, anio);
  if (!meses.length) return null;
  const haciaAtras = anioDesde != null && Number(anio) < Number(anioDesde);
  return nombreHoja(haciaAtras ? meses[meses.length - 1] : meses[0], anio);
};

/** Meses entre la pestana y el mes en curso (hora de Lima): 0 = en curso, 1 = proximo... */
export const distanciaMeses = (hoja) => {
  const p = parseHoja(hoja);
  if (!p) return 0;
  const h = ahoraLima();
  return (p.anio * 12 + p.mes) - (h.getFullYear() * 12 + h.getMonth() + 1);
};

/** 'mes en curso' / 'proximo mes' / 'mes anterior' / '' */
export const etiquetaDistancia = (d) => (d === 0 ? 'mes en curso' : d === 1 ? 'próximo mes' : d === -1 ? 'mes anterior' : '');

/** "DICIEMBRE 2027" -> "Diciembre 2027" */
export const nombreMesLegible = (hoja) => {
  const p = parseHoja(hoja);
  return p ? `${MESES[p.mes - 1]} ${p.anio}` : String(hoja || '');
};

// Hoja-mes de la fecha actual (el 1 de enero de 2027 ya es "ENERO 2027").
export const hojaDelMesActual = () => nombreHoja(ahoraLima().getMonth() + 1, ahoraLima().getFullYear());
export const mesActual = () => ahoraLima().getMonth() + 1;
export const anioActual = () => ahoraLima().getFullYear();

// El mes NO es global: cada usuario conserva la hoja-mes que eligio.
// Preferencia persistida por area en localStorage.
const STORAGE_HOJA_PREFERIDA = 'ocr_hoja_preferida';
export const leerHojaPreferida = (area = '') => {
  try { return localStorage.getItem(`${STORAGE_HOJA_PREFERIDA}_${area}`) || ''; } catch { return ''; }
};
export const guardarHojaPreferida = (area = '', hoja = '') => {
  try { localStorage.setItem(`${STORAGE_HOJA_PREFERIDA}_${area}`, hoja); } catch { void 0; }
};

// Resuelve la hoja-mes sugerida SIN imponer un mes global (ya no se lee CONFIG).
// Orden: hoja guardada por el usuario > config.sheetName > hoja del mes actual.
export const resolverHojaActiva = async (config, hojaSugerida = '') => {
  const base = (hojaSugerida && String(hojaSugerida).trim()) || config?.sheetName || hojaDelMesActual();
  return base;
};

// Elige la hoja inicial para un area validando contra las hojas-mes reales del libro.
// Siempre inicia en el mes actual para evitar flash al cargar.
export const hojaInicialParaArea = (_area = '', config = {}, hojasMes = []) => {
  const actual = hojaDelMesActual();
  if (hojasMes.includes(actual)) return actual;
  const candidatas = [config?.sheetName, ...hojasMes];
  for (const c of candidatas) {
    if (c && hojasMes.includes(c)) return c;
  }
  return hojasMes[0] || actual;
};

export const DIAS_SEMANA = [
  { id: 1, nombre: 'Lunes', corto: 'Lun', inicial: 'L' },
  { id: 2, nombre: 'Martes', corto: 'Mar', inicial: 'M' },
  { id: 3, nombre: 'Miercoles', corto: 'Mie', inicial: 'M' },
  { id: 4, nombre: 'Jueves', corto: 'Jue', inicial: 'J' },
  { id: 5, nombre: 'Viernes', corto: 'Vie', inicial: 'V' },
  { id: 6, nombre: 'Sabado', corto: 'Sab', inicial: 'S' },
  { id: 0, nombre: 'Domingo', corto: 'Dom', inicial: 'D' },
];

export const GRUPOS_DIAS_SEMANA = [
  { id: 'lunes-viernes', nombre: 'Lunes a Viernes', dias: [1, 2, 3, 4, 5] },
  { id: 'lunes-sabado', nombre: 'Lunes a Sabado', dias: [1, 2, 3, 4, 5, 6] },
  { id: 'fin-semana', nombre: 'Fin de Semana', dias: [6, 0] },
  { id: 'todos', nombre: 'Todos los dias', dias: [0, 1, 2, 3, 4, 5, 6] },
];

// ============================================
// JERARQUÍA DE GRADOS Y ORDENAMIENTO DE PERSONAL
// ============================================
export const JERARQUIA_GRADOS = [
  "CRNL SPNP", "CMDTE SPNP", "MAY SPNP", "CAP SPNP",
  "SS PNP", "SS SPNP", "SB PNP", "SB SPNP",
  "ST1 PNP", "ST1 SPNP", "ST2 PNP", "ST2 SPNP",
  "ST3 PNP", "ST3 SPNP", "S1 PNP", "S1 SPNP",
  "S2 PNP", "S2 SPNP", "S3 PNP", "S3 SPNP",
];

export const CATEGORIAS_FINAL = ['CIVIL', 'PERSONAL CIVIL', 'PC', 'CAS'];

export const GRADOS_CIVILES = ['CIVIL', 'PERSONAL CIVIL', 'PC', 'EMPLEADO CIVIL', 'TRABAJADOR CIVIL', 'CAS', 'EC.', 'EC PC'];

export const obtenerJerarquiaGrado = (grado) => {
  if (!grado) return 999;
  const gradoUpper = grado.toUpperCase().trim();
  const idx = JERARQUIA_GRADOS.findIndex(g => gradoUpper === g.toUpperCase());
  if (idx !== -1) return idx;
  for (let i = 0; i < JERARQUIA_GRADOS.length; i++) {
    if (gradoUpper.includes(JERARQUIA_GRADOS[i].toUpperCase()) ||
        JERARQUIA_GRADOS[i].toUpperCase().includes(gradoUpper)) return i;
  }
  if (CATEGORIAS_FINAL.some(c => gradoUpper.includes(c.toUpperCase()))) return 998;
  return 997;
};

export const ordenarPersonalPorGrado = (personal) => {
  return [...personal].sort((a, b) => {
    const ja = obtenerJerarquiaGrado(a.grado);
    const jb = obtenerJerarquiaGrado(b.grado);
    if (ja !== jb) return ja - jb;
    return (a.nombre || '').localeCompare(b.nombre || '', 'es');
  });
};

export const esPersonalCivil = (grado) => {
  if (!grado) return false;
  const gradoUpper = grado.toUpperCase().trim();
  return GRADOS_CIVILES.some(gc => gradoUpper.includes(gc) || gc.includes(gradoUpper));
};

// ============================================
// CONFIGURACIÓN DEL BACKEND - SOLO DEL .env
// ============================================
export const API_CONFIG = {
  baseUrl: import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1',
};

// ============================================
// CONFIGURACIÓN DE GOOGLE SHEETS (Legacy - usar API_CONFIG)
// ============================================
export const DEFAULT_GOOGLE_CONFIG = {
  // SEGURIDAD: el ID del libro, la API key y la URL del Apps Script ya NO van
  // en el JavaScript publico. Todo pasa por el backend (/sheets/*), que tiene
  // las credenciales. Estos valores son solo marcadores "configurado" que el
  // codigo existente usa como condicion (if (!config.apiKey) return ...).
  sheetId: 'via-backend',
  sheetName: hojaDelMesActual(),
  apiKey: 'via-backend',
  appsScriptUrl: 'via-backend'
};

// ============================================
// UTILIDAD: Serializar a JSON 100% ASCII
// ============================================
export const bodyAsciiJson = (obj) => JSON.stringify(obj).replace(/[\u007F-\uFFFF]/g, (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));

// ============================================
// PROXY AL BACKEND — TODAS las llamadas pasan por apiClient
// apiClient tiene guardia de token y manejo de 403 "Not authenticated".
// Estas funciones mantienen el CONTRATO de alto nivel que los
// componentes esperan:
//   - readSheet()         -> Array<Array<string>>  (filas)
//   - getSheetMetadata()  -> Array<string>         (nombres de hoja)
// El apiClient devuelve el JSON crudo del backend ({values: [...]},
// {sheets: [...]}); aqui se hace el "unwrapping".
// ============================================

/**
 * POST to backend proxy → Apps Script (with HMAC signing server-side)
 * Delega en apiClient: guardia de token + manejo de 403.
 * Devuelve la respuesta JSON del backend tal cual (no necesita unwrap).
 */
export async function postToAppsScript(_appsScriptUrl, payload) {
  return apiClient.post('/sheets/write', payload);
}

/**
 * Read sheet data through backend proxy.
 * Delega en apiClient y extrae `.values` para mantener el contrato
 * de alto nivel (array de filas).
 * @param {string} sheetName - Name of the sheet tab
 * @param {string} range - Optional range (e.g. "A1:Z100")
 * @returns {Promise<Array<Array<string>>>} - 2D array of values
 */
export async function readSheet(sheetName, range, { fresco = false } = {}) {
  const data = await apiClient.readSheet(sheetName, range);
  // `respaldo`: Google no respondio y el backend devolvio la ultima lectura
  // buena (puede ser anterior a cambios recientes). Con `fresco` se rechaza:
  // el tiempo real NO debe comparar contra datos viejos (revertia celdas
  // recien guardadas y volvia a bloquear areas desbloqueadas).
  if (fresco && data?.respaldo) throw new Error('Lectura desactualizada (Google Sheets no respondio)');
  // apiClient devuelve { values: [...] }. Los llamadores esperan el array.
  return data?.values || [];
}

// ============================================
// ESTADOS (bloqueo de areas por mes)
// ============================================
// Regla UNICA para interpretar la hoja ESTADOS (MES | AREA | ESTADO) en todo
// el front: comparacion sin espacios extra ni mayusculas/minusculas, y si una
// area aparece repetida para el mismo mes manda la ULTIMA fila. Antes el panel
// admin, el panel de trabajo y la vista movil usaban reglas distintas y, con
// filas duplicadas, uno mostraba "Disponible" y otro "Bloqueada".
export const normEstadoClave = (s) => String(s ?? '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .trim().toUpperCase().replace(/\s+/g, ' ');

/** { AREA_NORMALIZADA: true (bloqueada) | false } para la pestana `mes`. */
export function estadosDelMes(filas, mes) {
  const objetivo = normEstadoClave(mes);
  const res = {};
  (filas || []).forEach(f => {
    if (!f || normEstadoClave(f[0]) !== objetivo) return;
    const area = normEstadoClave(f[1]);
    if (!area) return;
    res[area] = normEstadoClave(f[2]) === 'FINALIZADO';
  });
  return res;
}

/** Lee ESTADOS y devuelve el mapa del mes. Lanza si no se pudo leer. */
export async function leerEstadosDelMes(mes) {
  // Siempre fresco: con datos viejos un area recien desbloqueada se volvia a
  // bloquear sola. Si falla, quien llama conserva el ultimo estado conocido.
  return estadosDelMes(await readSheet('ESTADOS', 'A:C', { fresco: true }), mes);
}

/** True si el area esta bloqueada (FINALIZADO) en el mapa de estadosDelMes. */
export const areaBloqueadaEn = (mapa, area) => mapa?.[normEstadoClave(area)] === true;

/**
 * Get spreadsheet metadata (list of sheet names) through backend proxy.
 * Delega en apiClient y extrae `.sheets` para mantener el contrato
 * de alto nivel (array de nombres).
 * @returns {Promise<Array<string>>} - List of sheet names
 */
export async function getSheetMetadata() {
  const data = await apiClient.getSheetMetadata('sheet');
  // apiClient devuelve { sheets: [...] }. Los llamadores esperan el array.
  return data?.sheets || [];
}

// ============================================
// APPS SCRIPT: validacion y verificacion de salud
// ============================================
// Valida que la URL tenga el formato de un Web App publicado (/macros/s/<ID>/exec o /dev).
// Descarta URLs tipo /macros/echo (deployment inexistente o mal configurado).
export const esUrlAppsScriptValida = (url) => {
  const u = String(url || '').trim();
  return /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/(exec|dev)\/?$/.test(u);
};

// Verifica si el deployment responde (GET al doGet, peticion simple sin preflight).
// Devuelve { ok, mensaje } sin lanzar excepciones.
export const verificarAppsScript = async (url) => {
  if (!url) return { ok: false, mensaje: 'No esta configurado (VITE_GOOGLE_APPS_SCRIPT_URL vacio en .env).' };
  if (!esUrlAppsScriptValida(url)) {
    return { ok: false, mensaje: 'La URL configurada no es un Web App valido de Apps Script. Debe terminar en /exec o /dev.' };
  }
  try {
    const r = await fetch(`${url}?accion=ping&ts=${Date.now()}`, { method: 'GET', cache: 'no-store' });
    if (r.ok) return { ok: true, mensaje: '' };
    return { ok: false, mensaje: `El deployment respondio ${r.status} (${r.statusText}). Verifique que el Apps Script este desplegado como Web App con acceso "Cualquier persona" y que VITE_GOOGLE_APPS_SCRIPT_URL use el /exec actual.` };
  } catch (e) {
    return { ok: false, mensaje: 'No se pudo conectar con el Apps Script. Revise su URL en el .env.' };
  }
};

// ============================================
// CÓDIGOS DE ÁREAS - Hospital Regional Policial Arequipa
// ============================================
export const CODIGOS_AREA = {
  'DIRECTOR DEL HOSPITAL REGIONAL AREQUIPA': 'H-001',
  'SECRETARIA': 'H-002',
  'AREA DE PLANEAMIENTO': 'H-003',
  'AREA DE EDUCACION': 'H-004',
  'OFICINA DE ADMINISTRACION': 'H-005',
  'AREA DE RECURSOS HUMANOS': 'H-006',
  'AREA DE LOGISTICA': 'H-007',
  'AREA DE CONTABILIDAD': 'H-008',
  'UNIDAD DE RELACIONES PUBLICAS Y ATENCION AL USUARIO': 'H-009',
  'UNIDAD DE GESTION DE LA CALIDAD': 'H-010',
  'UNIDAD DE ADMISION Y REGISTROS MEDICOS': 'H-011',
  'AREA DE ESTADISTICA': 'H-012',
  'AREA DE EPIDEMIOLOGIA': 'H-013',
  'AREA DE PROGRAMAS Y ESTRATEGIAS SANITARIAS': 'H-014',
  'UNIDAD DE TECNOLOGIA DE LA INFORMACION Y COMUNICACIONES': 'H-015',
  'DIVISION DE MEDICINA Y ESPECIALIDADES MEDICAS': 'H-016',
  'RECONOCIMIENTO MEDICO': 'H-017',
  'OFICINA DE REFERENCIAS Y CONTRAREFERENCIAS': 'H-018',
  'JUNTA MEDICA': 'H-019',
  'DIVISION DE CIRUGIA Y ESPECIALIDADES QUIRURGICAS': 'H-020',
  'DEPARTAMENTO DE OBSTETRICIA': 'H-022',
  'DEPARTAMENTO DE GINECOLOGIA': 'H-023',
  'DEPARTAMENTO DE MEDICINA PEDIATRICA': 'H-024',
  'DIVISION DE EMERGENCIA Y AREAS CRITICAS': 'H-025',
  'DEPARTAMENTO DE ASISTENCIA SOCIAL': 'H-026',
  'DEPARTAMENTO DE DIAGNOSTICO POR IMAGENES': 'H-027',
  'DEPARTAMENTO DE MEDICINA FISICA Y REHABILITACION': 'H-028',
  'DEPARTAMENTO DE NUTRICION': 'H-029',
  'DEPARTAMENTO DE ODONTOESTOMATOLOGIA': 'H-030',
  'DEPARTAMENTO DE PATOLOGIA CLINICA': 'H-031',
  'DEPARTAMENTO DE PSICOLOGIA': 'H-032',
  'DEPARTAMENTO DE FARMACIA': 'H-033',
  'DIVISION DE ENFERMERIA': 'H-034',
  'ÁREA DE MEDICINA Y ESPECIALIDADES MÉDICAS': 'H-035',
  'ÁREA DE CIRUGÍA Y ESPECIALIDADES QUIRÚRGICAS': 'H-036',
  'ANESTESIOLOGÍA Y CENTRO QUIRÚRGICO': 'H-037',
  'ÁREA MATERNO INFANTIL': 'H-038',
  'ÁREA DE EMERGENCIA Y ÁREAS CRÍTICAS': 'H-039',
  'ÁREA DE ATENCIÓN AMBULATORIA': 'H-040',
  'OFICIAL DE PERMANENCIA': 'H-041',
  'UNIDAD DE TRAMITE DOCUMENTARIO': 'H-042',
  'DEPARTAMENTO DE ANESTECIOLOGÍA Y CENTRO QUIRURGICO': 'H-043',
  'POSTA MEDICA POLICIAL SAN MARTIN DE PORRES': 'H-044',
  'POSTA MEDICA POLICIAL CAMANA': 'H-045',
  'POSTA MEDICA POLICIAL ISLAY': 'H-046',
  'ESCUELA DE EDUCACION SUPERIOR TECNICO PROFESIONAL': 'H-047',
  'UNIDAD DESCONCENTRADA DE DOSAJE ETILICO': 'H-048',
};

/**
 * Obtiene el código de un área por su nombre
 * @param {string} nombreArea - Nombre del área
 * @returns {string} Código del área o cadena vacía
 */
export const obtenerCodigoArea = (nombreArea) => {
  if (!nombreArea) return '';

  // Búsqueda exacta
  if (CODIGOS_AREA[nombreArea]) return CODIGOS_AREA[nombreArea];

  // Búsqueda sin tildes ni diferencias de acentos
  const nombreSinTildes = nombreArea.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

  for (const [key, value] of Object.entries(CODIGOS_AREA)) {
    const keySinTildes = key.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    if (keySinTildes === nombreSinTildes) return value;
  }

  return '';
};