// src/components/ocr/guardia.js
// Servicio de guardia del dia: Oficial de permanencia y Clase de dia.
// Se deduce del turno de cada persona (ya esta en el rol), sin datos extra.

import { valorACodigo, esSinServicio } from './constantes';

/** Codigos de guardia, en el orden en que se muestran. */
export const CODIGOS_GUARDIA = ['PD', 'PM', 'PT', 'PN', 'CD'];

export const ETIQUETA_GUARDIA = {
  PD: { titulo: 'Oficial de permanencia', detalle: 'Diurno' },
  PM: { titulo: 'Oficial de permanencia', detalle: 'Mañana' },
  PT: { titulo: 'Oficial de permanencia', detalle: 'Tarde' },
  PN: { titulo: 'Oficial de permanencia', detalle: 'Nocturno' },
  CD: { titulo: 'Clase de día', detalle: '' },
};

/**
 * Personas de guardia a partir de una lista y una funcion que da el texto o
 * codigo de turno de cada una. Devuelve [{ codigo, persona }] ordenado.
 */
export const personasDeGuardia = (lista = [], turnoDe) => {
  const out = [];
  for (const p of lista) {
    if (esSinServicio(p.area)) continue;
    const codigo = valorACodigo(turnoDe(p));
    if (CODIGOS_GUARDIA.includes(codigo)) out.push({ codigo, persona: p });
  }
  return out.sort((a, b) => CODIGOS_GUARDIA.indexOf(a.codigo) - CODIGOS_GUARDIA.indexOf(b.codigo));
};

/** Telefono listo para enlace tel: (solo digitos y +). */
export const telefonoLlamable = (cel = '') => {
  const t = String(cel).replace(/[^\d+]/g, '');
  return t.length >= 6 ? t : '';
};
