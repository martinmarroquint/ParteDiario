// src/utils/fechaLima.js
// "Hoy" segun la hora de Peru (America/Lima), igual que el backend.
//
// El reloj del celular o la PC puede estar en otra zona horaria (o mal
// configurado): con `new Date()` el calendario, la guardia del dia y los
// ausentes podian marcar un dia distinto al del servidor cerca de la
// medianoche. `ahoraLima()` devuelve un Date cuyos campos locales
// (getFullYear, getMonth, getDate, getDay, getHours...) son los de Lima, asi
// que el codigo existente sigue funcionando sin cambios.
//
// Usar SOLO para "que dia/hora es" en el calendario. Para marcas de tiempo
// que se envian al servidor (toISOString, Date.now) seguir usando el reloj
// real.

const ZONA = 'America/Lima';

let formato = null;
const obtenerFormato = () => {
  if (formato) return formato;
  try {
    formato = new Intl.DateTimeFormat('en-US', {
      timeZone: ZONA, hourCycle: 'h23',
      year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
  } catch {
    formato = false; // navegador sin soporte de zonas: se usa el reloj local
  }
  return formato;
};

/** Fecha y hora actuales de Lima, como Date "local". */
export const ahoraLima = () => {
  const real = new Date();
  const f = obtenerFormato();
  if (!f) return real;
  const p = {};
  for (const { type, value } of f.formatToParts(real)) p[type] = Number(value);
  if (!p.year || !p.month || !p.day) return real;
  return new Date(p.year, p.month - 1, p.day, p.hour % 24 || 0, p.minute || 0, p.second || 0);
};

/** Dia, mes (1-12) y anio de hoy en Lima. */
export const hoyLima = () => {
  const h = ahoraLima();
  return { dia: h.getDate(), mes: h.getMonth() + 1, anio: h.getFullYear() };
};
