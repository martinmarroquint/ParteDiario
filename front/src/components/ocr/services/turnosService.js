// src/components/ocr/services/turnosService.js
// Turnos vigentes desde el backend (GET /roles/turnos).
//
// La FUENTE DE VERDAD es la pestana BD del libro de Google Sheets: define que
// turnos existen, su texto exacto y sus horas. El backend agrega la
// abreviatura y los colores. Si la API no responde, se usa el respaldo de
// constantes.js (TURNOS_BASE), que solo sirve sin conexion.
import apiClient from './apiClient';
import { TURNOS_BASE } from '../constantes';

let turnosCache = null;
let turnosPromise = null;

const BASE_POR_CODIGO = Object.fromEntries(TURNOS_BASE.map(t => [t.codigo, t]));
const GRIS = { color: '#E2E8F0', texto: '#2D3748' };

/**
 * Normaliza lo que manda la API. Solo existen los turnos que vienen de BD
 * (no se agregan los del respaldo: si se quita un turno de la hoja, deja de
 * ofrecerse). Si un backend antiguo no envia colores, se usan los locales.
 */
export function normalizarTurnos(desdeApi) {
  const vistos = new Set();
  const lista = [];
  for (const t of desdeApi || []) {
    if (!t?.codigo || vistos.has(t.codigo)) continue;
    vistos.add(t.codigo);
    const base = BASE_POR_CODIGO[t.codigo];
    lista.push({
      codigo: t.codigo,
      nombre: t.nombre || base?.nombre || t.codigo,
      horas: Number.isFinite(Number(t.horas)) ? Number(t.horas) : (base?.horas || 0),
      color: t.color || base?.color || GRIS.color,
      texto: t.texto || base?.texto || GRIS.texto,
    });
  }
  return lista;
}

/** Turnos vigentes (con cache). Sin API, el respaldo local. */
export async function loadTurnos() {
  if (turnosCache) return turnosCache;
  if (turnosPromise) return turnosPromise;
  let delServidor = false;
  turnosPromise = (async () => {
    try {
      const result = await apiClient.get('/roles/turnos');
      const lista = normalizarTurnos(result?.turnos);
      delServidor = lista.length > 0;
      return delServidor ? lista : TURNOS_BASE.map(t => ({ ...t }));
    } catch (e) {
      console.warn('No se pudieron cargar los turnos del servidor; se usa el respaldo local:', e);
      return TURNOS_BASE.map(t => ({ ...t }));
    }
  })();
  try {
    const turnos = await turnosPromise;
    // El respaldo no se guarda: la proxima carga vuelve a intentar el servidor.
    if (delServidor) turnosCache = turnos;
    return turnos;
  } finally {
    turnosPromise = null;
  }
}

/** Olvida la cache (la proxima carga vuelve a pedir al servidor). */
export function invalidateTurnosCache() {
  turnosCache = null;
  turnosPromise = null;
}
