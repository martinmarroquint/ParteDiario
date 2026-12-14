import { ahoraLima } from '../../../utils/fechaLima';
// src/components/ocr/movil/calendario.js
// Calendario de la vista movil: UNA sola fuente de verdad para semanas y dias.
//
// Regla (igual que escritorio, VistaUsuario y solicitudes): la semana va de
// LUNES a DOMINGO. Cada dia se calcula con el calendario real del anio/mes
// (new Date(anio, mes-1, dia)), nunca con posiciones fijas.

/** Encabezados lunes-primero. `dow` es el valor de Date.getDay() (0 = domingo). */
export const SEMANA = [
  { dow: 1, ini: 'L', corto: 'Lun', largo: 'Lunes' },
  { dow: 2, ini: 'M', corto: 'Mar', largo: 'Martes' },
  { dow: 3, ini: 'X', corto: 'Mié', largo: 'Miércoles' },
  { dow: 4, ini: 'J', corto: 'Jue', largo: 'Jueves' },
  { dow: 5, ini: 'V', corto: 'Vie', largo: 'Viernes' },
  { dow: 6, ini: 'S', corto: 'Sáb', largo: 'Sábado' },
  { dow: 0, ini: 'D', corto: 'Dom', largo: 'Domingo' },
];

export const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** Posicion lunes-primero (0 = lunes ... 6 = domingo) de una fecha. */
export const posLunes = (fecha) => (fecha.getDay() + 6) % 7;

export const diasDelMes = (anio, mes) => new Date(anio, mes, 0).getDate();

/** Huecos antes del dia 1 en una semana lunes-primero. */
export const offsetMes = (anio, mes) => posLunes(new Date(anio, mes - 1, 1));

/** Cantidad de semanas (filas) que ocupa el mes. */
export const totalSemanasMes = (anio, mes) => Math.ceil((diasDelMes(anio, mes) + offsetMes(anio, mes)) / 7);

const mismaFecha = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/**
 * Los 7 dias (lunes..domingo) de la semana `semana` (0..) del mes.
 * Los dias de otro mes vienen con `fuera: true` (se muestran atenuados y no se
 * editan: pertenecen a otra pestana del libro).
 */
export const slotsSemana = (anio, mes, semana) => {
  const hoy = ahoraLima();
  const inicio = new Date(anio, mes - 1, 1 - offsetMes(anio, mes) + semana * 7);
  const slots = [];
  for (let i = 0; i < 7; i++) {
    const f = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + i);
    const dow = f.getDay();
    slots.push({
      fecha: `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`,
      dia: f.getDate(),
      mes: f.getMonth() + 1,
      diaSemana: dow,
      fuera: f.getMonth() !== mes - 1,
      esFinDeSemana: dow === 0 || dow === 6,
      esHoy: mismaFecha(f, hoy),
    });
  }
  return slots;
};

/** Semana (0..) que contiene `dia` dentro del mes. */
export const semanaDelDia = (anio, mes, dia) => Math.floor((dia - 1 + offsetMes(anio, mes)) / 7);

/** Semana que contiene hoy si el mes es el actual; si no, la primera. */
export const semanaInicial = (mes, anio) => {
  const hoy = ahoraLima();
  if (hoy.getMonth() + 1 !== mes || hoy.getFullYear() !== anio) return 0;
  return semanaDelDia(anio, mes, hoy.getDate());
};

/** Celdas del mes completo (lunes-primero), con null para los huecos. */
export const celdasMes = (anio, mes) => {
  const total = diasDelMes(anio, mes);
  const off = offsetMes(anio, mes);
  const hoy = ahoraLima();
  const celdas = Array(off).fill(null);
  for (let d = 1; d <= total; d++) {
    const f = new Date(anio, mes - 1, d);
    const dow = f.getDay();
    celdas.push({ dia: d, diaSemana: dow, esFinDeSemana: dow === 0 || dow === 6, esHoy: mismaFecha(f, hoy), pasado: f < new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()) });
  }
  while (celdas.length % 7) celdas.push(null);
  return celdas;
};

/** "14 – 20 dic" / "29 dic – 4 ene" (solo dias del mes, sin los de otro mes). */
export const rangoSemana = (slots) => {
  const dentro = slots.filter(s => !s.fuera);
  if (!dentro.length) return '';
  const a = dentro[0], b = dentro[dentro.length - 1];
  return a.dia === b.dia ? `${a.dia} ${MESES_CORTOS[a.mes - 1]}` : `${a.dia} – ${b.dia} ${MESES_CORTOS[b.mes - 1]}`;
};

/** Texto de fecha largo: "Domingo 13 de diciembre". */
export const fechaLarga = (anio, mes, dia) => {
  const f = new Date(anio, mes - 1, dia);
  const s = SEMANA.find(x => x.dow === f.getDay());
  const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  return `${s?.largo || ''} ${dia} de ${meses[mes - 1]}`;
};
