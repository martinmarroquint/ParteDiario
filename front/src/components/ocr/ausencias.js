// src/components/ocr/ausencias.js
// Vacaciones y descanso medico: se deducen del turno de cada dia en el rol.
// Vacaciones incluye "PERMISO A CUENTA DE VACACIONES" (igual que el parte diario).

import { valorACodigo, esSinServicio } from './constantes';

export const TIPOS_AUSENCIA = [
  { k: 'VAC', label: 'Vacaciones', codigos: ['V', 'PCV'], color: '#FF0000', suave: 'bg-red-50 text-red-700 border-red-200' },
  { k: 'DM', label: 'Descanso médico', codigos: ['DM'], color: '#D08AFF', suave: 'bg-purple-50 text-purple-700 border-purple-200' },
];

export const tipoDeAusencia = (valor) => {
  const c = valorACodigo(valor);
  return TIPOS_AUSENCIA.find(t => t.codigos.includes(c))?.k || null;
};

/** Ausentes en un dia: { VAC: [persona...], DM: [persona...] }. */
export const ausentesDelDia = (lista = [], turnoDe) => {
  const out = { VAC: [], DM: [] };
  for (const p of lista) {
    const t = tipoDeAusencia(turnoDe(p));
    if (t) out[t].push(p);
  }
  return out;
};

/**
 * Periodos del mes por persona: dias consecutivos con el mismo tipo forman un
 * periodo. [{ persona, tipo, desde, hasta, dias }] ordenado por inicio.
 */
export const periodosDelMes = (personal = [], turnos = {}, totalDias = 31) => {
  const out = [];
  for (const p of personal) {
    const fila = turnos[p.id] || {};
    let actual = null;
    for (let d = 1; d <= totalDias + 1; d++) {
      const t = d <= totalDias ? tipoDeAusencia(fila[d]) : null;
      if (actual && t === actual.tipo && d === actual.hasta + 1) {
        actual.hasta = d;
        continue;
      }
      if (actual) { actual.dias = actual.hasta - actual.desde + 1; out.push(actual); actual = null; }
      if (t) actual = { persona: p, tipo: t, desde: d, hasta: d };
    }
  }
  return out.sort((a, b) => a.desde - b.desde || String(a.persona.nombre).localeCompare(String(b.persona.nombre)));
};

const claveArea = (a) => String(a || '').trim().toUpperCase();

/**
 * Personal cuyas vacaciones / descansos medicos puede ver la cuenta:
 *  - administrador: todas las areas
 *  - jefe o usuario de consulta: solo sus areas asignadas
 *  - usuario comun: ninguna (null => no se muestra el modulo)
 */
export const personalAusenciasVisible = (personal = [], { esAdmin = false, esJefe = false, esVisualizador = false, user = null } = {}) => {
  personal = personal.filter(p => !esSinServicio(p.area));
  if (esAdmin) return personal;
  if (!esJefe && !esVisualizador) return null;
  const mias = new Set([...(user?.areas || []), ...(user?.areas_consulta || [])].map(claveArea).filter(Boolean));
  if (!mias.size) return null; // sin area asignada: solo el admin ve todas
  return personal.filter(p => mias.has(claveArea(p.area)));
};
