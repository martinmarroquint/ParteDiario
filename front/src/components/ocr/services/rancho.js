// src/components/ocr/services/rancho.js
// ============================================================
// RANCHO DEL DIA — espejo del QUERY de la pestana "RANCHO" (celda C4)
// ------------------------------------------------------------
// La pestana arma la lista con:
//   QUERY({mes!B:AJ, SWITCH(grado), SWITCH(turno del dia)},
//     "SELECT Col1, Col2, ColDia
//      WHERE ColDia IN (turnos con rancho)
//        AND Col1 NOT IN (CIVIL, SERUM, CAS, EC. PC.)
//      ORDER BY Col37 ASC, Col36 ASC")
// Aqui se replica igual, leyendo siempre la hoja del mes en vivo, para
// cualquier dia y sin tocar A1/B1 de la pestana.
// Si se cambia la formula en el Sheets, actualizar estas constantes.
// ============================================================

/** Turnos que reciben rancho (comparacion exacta, como en el QUERY). */
export const TURNOS_RANCHO = [
  '12 HRS M',
  '24 X 48',
  'SERVICIO CONTINUO',
  'SERVICIO',
  'ADMINISTRATIVO',
  'OFICIAL DE PERMANENCIA (DIURNO)',
  'CLASE DE DIA',
];

/** Grados excluidos (Col1 <> ...). */
export const GRADOS_SIN_RANCHO = ['CIVIL', 'SERUM', 'CAS', 'EC. PC.'];

/** Col36: SWITCH del grado (default 99). */
const ORDEN_GRADO = {
  'CRNL SPNP': 1, 'CMDTE SPNP': 2, 'MAY SPNP': 3, 'CAP SPNP': 4,
  'SS PNP': 5, 'SS SPNP': 6, 'SB PNP': 7, 'SB SPNP': 8,
  'ST1 PNP': 9, 'ST1 SPNP': 10, 'ST2 PNP': 11, 'ST2 SPNP': 12,
  'ST3 PNP': 13, 'ST3 SPNP': 14, 'S1 PNP': 15, 'S1 SPNP': 16,
  'S2 PNP': 17, 'S2 SPNP': 18, 'S3 PNP': 19, 'S3 SPNP': 20,
};

/** Col37: SWITCH del turno del dia (default 3). */
const ORDEN_TURNO = { 'SERVICIO CONTINUO': 1, 'OFICIAL DE PERMANENCIA (DIURNO)': 2 };

const SET_TURNOS = new Set(TURNOS_RANCHO);
const SET_EXCLUIDOS = new Set(GRADOS_SIN_RANCHO);

/**
 * Lista del rancho de un dia.
 * @param {Array<Array<string>>} filas  hoja del mes leida desde la columna A (A:AJ), fila 1 incluida
 * @param {number} dia                  dia del mes (1..31)
 * @returns {Array<{n:number, grado:string, nombre:string, horario:string}>}
 */
export function listaRancho(filas, dia) {
  // En B:AJ: Col1=B grado, Col2=C nombre, Col3=D area, Col4=E celular, Col5=F dia 1.
  // Leyendo desde A, el indice JS es: grado=1, nombre=2, dia d = 4 + d.
  const colDia = 4 + Number(dia);
  const lista = [];
  (filas || []).forEach((f) => {
    if (!f) return;
    const grado = f[1] ?? '';
    // Dado de baja (SIN_SERVICIO): no va en el rancho aunque su fila guarde turnos.
    if (String(f[3] ?? '').trim().toUpperCase().split(' ').join('_') === 'SIN_SERVICIO') return;
    const turno = f[colDia] ?? '';
    if (!SET_TURNOS.has(turno)) return;
    if (SET_EXCLUIDOS.has(grado)) return;
    lista.push({ grado, nombre: f[2] ?? '', horario: turno });
  });
  // ORDER BY Col37 ASC, Col36 ASC (sort estable: empates conservan el orden de la hoja)
  lista.sort((a, b) =>
    (ORDEN_TURNO[a.horario] ?? 3) - (ORDEN_TURNO[b.horario] ?? 3)
    || (ORDEN_GRADO[a.grado] ?? 99) - (ORDEN_GRADO[b.grado] ?? 99));
  return lista.map((r, i) => ({ n: i + 1, ...r }));
}

const DIAS_ABR = ['DOM', 'LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB'];
const MESES_ABR = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEPT', 'OCT', 'NOV', 'DIC'];

/** Igual que UPPER(TEXT(fecha, "ddd-dmmm")) en la pestana: "MAR-15DIC". */
export function etiquetaFechaRancho(anio, mes, dia) {
  const f = new Date(Number(anio), Number(mes) - 1, Number(dia));
  return `${DIAS_ABR[f.getDay()]}-${f.getDate()}${MESES_ABR[f.getMonth()]}`;
}

export const tituloRancho = (anio, mes, dia) =>
  `RELACION DEL PERSONAL DEL HOSREPOL AREQUIPA PARA RANCHO ${etiquetaFechaRancho(anio, mes, dia)}`;
