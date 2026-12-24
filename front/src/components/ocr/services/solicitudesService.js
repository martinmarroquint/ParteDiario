// src/components/ocr/services/solicitudesService.js
// Solicitudes service - thin wrapper around apiClient
// Follows mesa_de_partes pattern: call apiClient directly, let component handle errors

import { apiClient } from './apiClient';

export const ESTADOS = {
  PENDIENTE: 'PENDIENTE',
  APROBADO: 'APROBADO',
  DESAPROBADO: 'DESAPROBADO',
  CANCELADO: 'CANCELADO',
};

export const ESTADOS_META = {
  [ESTADOS.PENDIENTE]:   { etiqueta: 'Pendiente',    cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  [ESTADOS.APROBADO]:    { etiqueta: 'Aprobado',     cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  [ESTADOS.DESAPROBADO]: { etiqueta: 'Denegado',     cls: 'bg-red-50 text-red-700 border-red-200' },
  [ESTADOS.CANCELADO]:   { etiqueta: 'Cancelado',    cls: 'bg-gray-50 text-gray-500 border-gray-200' },
};

const NIVEL_LABELS = {
  1: 'Jefe de Area',
  2: 'Jefe de Departamento',
  3: 'Jefe de Division',
  4: 'Administrador',
};

export const getNivelLabel = (nivel) => NIVEL_LABELS[nivel] || `Nivel ${nivel}`;

export const TIPOS_CAMBIO = [
  { value: 'INTERCAMBIO CON COMPAÑERO', label: 'Intercambio con companero' },
  { value: 'DESCANSO MEDICO', label: 'Descanso medico' },
  { value: 'COMISION', label: 'Comision' },
  { value: 'EMERGENCIA', label: 'Emergencia' },
  { value: 'COORDINACION', label: 'Coordinacion' },
  { value: 'OTRO', label: 'Otro' },
];

// ---- Novedades y urgencia (mismas reglas para el contador y la bandeja) ----

/** Clave del ultimo momento en que el usuario abrio la bandeja. */
export const claveVistas = (user) => `ocr_solicitudes_vistas_${user?.id || user?.usuario || 'anon'}`;

/** True si OTRO (jefe, compañero o el sistema al vencer) actuo despues de `vistoMs`. */
export const tieneNovedad = (s, vistoMs, miId) => (Array.isArray(s?.historial) ? s.historial : []).some(h => {
  const ms = h?.fecha ? new Date(h.fecha).getTime() : 0;
  return ms > vistoMs && Number(h?.aprobador_id) !== Number(miId);
});

/** True si el usuario es el COMPAÑERO de un intercambio (su paso de conformidad). */
export const soyCompanero = (s, miId) => !!miId && (s?.cadena || [])
  .some(p => Number(p?.nivel) === 0 && Number(p?.user_id) === Number(miId));

/**
 * Dias que quedan para decidir. El backend la cierra cuando llega el primer
 * dia del cambio: 0 = hoy es el ultimo dia. null si no hay dias.
 */
export const diasParaVencer = (s, hoy) => {
  const dias = (s?.participantes || []).flatMap(p => (p.cambios || []).map(c => Number(c.dia))).filter(Boolean);
  if (!dias.length || !s.mes || !s.anio) return null;
  const primero = new Date(Number(s.anio), Number(s.mes) - 1, Math.min(...dias));
  const base = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  return Math.round((primero - base) / 86400000) - 1;
};

export const solicitudesService = {
  getRevisadas: () => apiClient.getRevisadasSolicitudes(),
  // All methods delegate directly to apiClient and let errors propagate
  // The calling component handles errors (like mesa_de_partes does)
  getMisSolicitudes: () => apiClient.getSolicitudes(),
  getBandeja: () => apiClient.getBandejaSolicitudes(),
  getSolicitud: (id) => apiClient.getSolicitud(id),
  crearSolicitud: (data) => apiClient.crearSolicitud(data),
  aprobarSolicitud: (id, data) => apiClient.aprobarSolicitud(id, data),
  rechazarSolicitud: (id, data) => apiClient.rechazarSolicitud(id, data),
  cancelarSolicitud: (id, data) => apiClient.cancelarSolicitud(id, data),
  getEstadisticas: () => apiClient.getEstadisticasSolicitudes(),

  getEstadoLabel(estado) {
    return ESTADOS_META[estado]?.etiqueta || estado;
  },

  getEstadoColor(estado) {
    return ESTADOS_META[estado]?.cls || 'bg-gray-100 text-gray-800';
  },
};

export default solicitudesService;
