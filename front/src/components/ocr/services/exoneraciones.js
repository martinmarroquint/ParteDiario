// src/components/ocr/services/exoneraciones.js
// ============================================================
// EXONERACION DE ESFUERZO FISICO
// No modifica el rol: es un indicador con fecha de inicio y de termino
// (suelen ser 15 dias). Se guarda en la pestana EXONERACIONES por el backend.
// La interfaz lo muestra como un punto ambar en las celdas de esos dias.
// ============================================================

import { useCallback, useEffect, useState } from 'react';
import { apiClient } from './apiClient';
import { mismoDni } from './rolMes';

export const DIAS_EXONERACION_DEFECTO = 15;
export const COLOR_EXONERACION = '#F59E0B'; // ambar: "precaucion", distinto a los turnos

const normNombre = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toUpperCase().replace(/\s+/g, ' ').trim();

const pad = (n) => String(n).padStart(2, '0');
export const fechaISO = (anio, mes, dia) => `${anio}-${pad(mes)}-${pad(dia)}`;

/** 'YYYY-MM-DD' + n dias (n puede ser negativo). */
export const sumarDias = (iso, n) => {
  const [a, m, d] = String(iso).split('-').map(Number);
  const f = new Date(a, m - 1, d + n);
  return fechaISO(f.getFullYear(), f.getMonth() + 1, f.getDate());
};

/** '2026-12-15' -> '15/12/2026'. */
export const fechaCorta = (iso) => {
  const [a, m, d] = String(iso || '').split('-');
  return a && m && d ? `${d}/${m}/${a}` : String(iso || '');
};

/** La exoneracion es de esta persona (DNI primero; nombre si falta un DNI). */
export const esDePersona = (exo, persona) => {
  if (exo.dni && persona?.dni) return mismoDni(exo.dni, persona.dni);
  return !!exo.nombre && normNombre(exo.nombre) === normNombre(persona?.nombre);
};

/** Exoneraciones (de la lista) que cubren la fecha ISO. */
export const exoneracionesEnFecha = (exos, iso) =>
  (exos || []).filter(e => e.desde <= iso && iso <= e.hasta);

/**
 * Dias del mes exonerados por persona: Map(emp.id -> Map(dia -> exoneracion)).
 * Solo incluye a quienes tienen al menos un dia.
 */
export const diasExoneradosDelMes = (personal, exos, anio, mes) => {
  const out = new Map();
  if (!exos?.length || !personal?.length) return out;
  const ini = fechaISO(anio, mes, 1);
  const fin = fechaISO(anio, mes, new Date(anio, mes, 0).getDate());
  const delMes = exos.filter(e => e.desde <= fin && e.hasta >= ini);
  if (!delMes.length) return out;
  const total = new Date(anio, mes, 0).getDate();
  for (const p of personal) {
    const suyas = delMes.filter(e => esDePersona(e, p));
    if (!suyas.length) continue;
    const dias = new Map();
    for (let d = 1; d <= total; d++) {
      const iso = fechaISO(anio, mes, d);
      const e = suyas.find(x => x.desde <= iso && iso <= x.hasta);
      if (e) dias.set(d, e);
    }
    if (dias.size) out.set(p.id, dias);
  }
  return out;
};

/** Texto corto para el tooltip de una celda. */
export const textoExoneracion = (e) =>
  e ? `Exonerado de esfuerzo físico del ${fechaCorta(e.desde)} al ${fechaCorta(e.hasta)}${e.medico ? ` · Dr(a). ${e.medico}` : ''}${e.documento ? ` · ${e.documento}` : ''}` : '';

// Cache por anio compartida entre vistas (evita pedir lo mismo varias veces).
const cache = new Map();          // anio -> { ts, datos }
const oyentes = new Set();
const TTL = 60 * 1000;

export async function cargarExoneraciones(anio, { fresco = false } = {}) {
  const c = cache.get(anio);
  if (!fresco && c && Date.now() - c.ts < TTL) return c.datos;
  const r = await apiClient.getExoneraciones(anio);
  const datos = Array.isArray(r?.exoneraciones) ? r.exoneraciones : [];
  cache.set(anio, { ts: Date.now(), datos });
  return datos;
}

/** Avisa a las vistas abiertas que hubo un registro o una anulacion. */
export const notificarCambioExoneraciones = () => {
  cache.clear();
  oyentes.forEach(fn => { try { fn(); } catch { /* noop */ } });
};

/**
 * Exoneraciones visibles del anio (el backend ya filtra por permisos).
 * Si falla (p. ej. backend sin el modulo), devuelve [] sin romper la vista.
 */
export const useExoneraciones = (anio) => {
  const [exos, setExos] = useState([]);
  const [version, setVersion] = useState(0);
  const recargar = useCallback(() => setVersion(v => v + 1), []);

  useEffect(() => {
    oyentes.add(recargar);
    return () => { oyentes.delete(recargar); };
  }, [recargar]);

  useEffect(() => {
    if (!anio) return undefined;
    let vivo = true;
    cargarExoneraciones(anio)
      .then(d => { if (vivo) setExos(d); })
      .catch(() => { if (vivo) setExos([]); });
    return () => { vivo = false; };
  }, [anio, version]);

  return { exoneraciones: exos, recargar };
};
