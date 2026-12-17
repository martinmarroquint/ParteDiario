// src/components/ocr/services/rolMes.js
// Logica COMPARTIDA del rol mensual entre la vista de escritorio (PanelTrabajo)
// y la movil (MobileRolView). Antes cada una tenia su copia y ya habian
// empezado a diferir. Son funciones puras (sin estado de React).
//
// Hoja del mes: A=DNI B=GRADO C=NOMBRE D=AREA E=(libre) F..AJ = dias 1..31.
// El id de cada persona es su indice de fila (fila 2 de la hoja -> id 1).

import { readSheet, valorACodigo } from '../constantes';
import { colaGuardado } from './colaGuardado';

export const RANGO_MES = 'A:AJ';

const normNombre = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toUpperCase().replace(/\s+/g, ' ').trim();

// Un texto es DNI (o carnet de extranjeria) si tiene 6-12 letras/numeros e
// INCLUYE numeros. En 13 cuentas el campo dni guarda el usuario de ingreso
// ("vizcarrazorrilla"): tomarlo como DNI hacia que no encontraran su fila
// en "Mi rol" (se comparaba con el DNI real y no habia respaldo por nombre).
export const pareceDni = (texto) => {
  const t = String(texto || '').trim();
  return /^[0-9A-Za-z]{6,12}$/.test(t) && /\d/.test(t);
};

/**
 * DNI comparable: sin ceros a la izquierda si es numerico. En el libro hay
 * DNIs que perdieron el 0 ('02429638' en el rol, '2429638' en la cuenta):
 * como texto exacto parecian personas distintas. Misma regla que el backend
 * (app/utils/dni.py).
 */
export const normDni = (valor) => {
  const t = String(valor || '').trim().toUpperCase();
  return /^\d+$/.test(t) ? (t.replace(/^0+/, '') || '0') : t;
};
export const mismoDni = (a, b) => { const x = normDni(a); return !!x && x === normDni(b); };

// DNI de la cuenta: el campo dni o el usuario de ingreso, solo si PARECEN
// un DNI. Cuentas tipo "jgarcia" no tienen DNI: se identifican por nombre.
const dniDeCuenta = (u) => {
  const dni = String(u?.dni || '').trim();
  if (pareceDni(dni)) return dni;
  const usuario = String(u?.usuario || '').trim();
  return pareceDni(usuario) ? usuario : '';
};

/**
 * true si la fila del rol es la del propio usuario.
 * El DNI es la llave (es el usuario de ingreso). El nombre solo se usa cuando
 * falta el DNI en la fila o en la cuenta: si ambos tienen DNI y no coinciden
 * es OTRA persona, aunque se llame igual (homonimos).
 */
export const esFilaPropia = (persona, usuario) => {
  if (!persona || !usuario) return false;
  const dniUsuario = dniDeCuenta(usuario);
  const dniFila = String(persona.dni || '').trim();
  if (dniUsuario && dniFila) return mismoDni(dniUsuario, dniFila);
  const nombre = normNombre(usuario.nombre);
  return !!nombre && normNombre(persona.nombre) === nombre;
};

/**
 * Celdas SIN turno del personal de un area, para validar antes de entregar
 * el rol (una celda vacia deja incompleto el parte diario de ese dia).
 * `areaDe(emp)` permite usar el area ya trasladada en el panel.
 * Devuelve [{ emp, dias: [3, 15, ...] }] solo de quienes tienen vacios.
 */
export const celdasVaciasDelArea = (personal, turnos, area, totalDias, areaDe = (e) => e.area) => {
  const objetivo = normNombre(area);
  const salida = [];
  for (const emp of personal || []) {
    const a = normNombre(areaDe(emp));
    if (!a || a === 'SIN_SERVICIO' || (objetivo && a !== objetivo)) continue;
    const fila = turnos?.[emp.id] || {};
    const dias = [];
    for (let d = 1; d <= totalDias; d++) if (!String(fila[d] || '').trim()) dias.push(d);
    if (dias.length) salida.push({ emp, dias });
  }
  return salida;
};

export const HOJA_CELDA_MODIFICADA = 'CELDA_MODIFICADA';

/**
 * Filas de la hoja del mes -> personas y turnos.
 * Incluye los cambios de ESTE equipo que el servidor aun no confirmo (p. ej.
 * si se recargo sin conexion), para que no "desaparezcan" de la pantalla.
 * @returns {{ todos: object[], turnos: object, textos: object, areas: object }}
 */
export const parsearHojaMes = (rows, totalDias, hoja) => {
  const todos = [], turnos = {}, textos = {}, areas = {};
  for (let i = 1; i < (rows || []).length; i++) {
    const cols = rows[i];
    if (!cols || cols.length < 3) continue;
    const area = String(cols[3] || '').trim();
    todos.push({
      id: i, fila: i + 1,
      dni: String(cols[0] || '').trim(),
      grado: String(cols[1] || '').trim(),
      nombre: String(cols[2] || '').trim(),
      area, areaOriginal: area,
    });
    const te = {}, tx = {};
    for (let d = 1; d <= totalDias; d++) {
      const val = String(cols[4 + d] || '').trim();
      tx[d] = val;
      te[d] = valorACodigo(val);
    }
    turnos[i] = te; textos[i] = tx; areas[i] = area;
  }
  if (hoja) {
    for (const p of colaGuardado.pendientesDeHoja(hoja)) {
      const id = p.fila - 1;
      if (turnos[id]) turnos[id] = { ...turnos[id], [p.dia]: valorACodigo(p.valor) };
    }
  }
  return { todos, turnos, textos, areas };
};

/** Filas de CELDA_MODIFICADA -> Map("empId-dia" -> info) de esa pestana. */
export const parsearCeldasModificadas = (rows, hoja) => {
  const mapa = new Map();
  for (let m = 1; m < (rows || []).length; m++) {
    const row = rows[m];
    if (String(row[0] || '') !== hoja) continue;
    const fila = parseInt(row[1], 10), dia = parseInt(row[2], 10);
    if (!fila || !dia) continue;
    mapa.set(`${fila - 1}-${dia}`, {
      valorAnterior: String(row[3] || '').trim(),
      valorNuevo: String(row[4] || '').trim(),
      responsable: String(row[5] || ''),
      fecha: row[6] || '',
      tipo: String(row[7] || 'directo'),
    });
  }
  return mapa;
};

/** Marcas de celdas modificadas de una pestana (Map vacio si falla). */
export const leerCeldasModificadas = async (hoja, opciones) => {
  try {
    return parsearCeldasModificadas(await readSheet(HOJA_CELDA_MODIFICADA, 'A:H', opciones), hoja);
  } catch {
    return null; // las marcas son opcionales: quien llama conserva las actuales
  }
};

/**
 * true si cambio la estructura de la hoja (altas, bajas, filas movidas,
 * traslados de area): en ese caso hay que recargar completo.
 */
export const cambioEstructura = (rows, todos) => {
  const conNombre = (rows || []).slice(1).filter(c => c && c.length >= 3).length;
  return conNombre !== todos.length || todos.some(emp => {
    const c = rows[emp.id] || [];
    return String(c[0] || '').trim() !== emp.dni
      || String(c[2] || '').trim() !== emp.nombre
      || String(c[3] || '').trim() !== (emp.areaOriginal ?? emp.area);
  });
};

/**
 * true si la lectura es ANTERIOR a cambios que este equipo ya guardo: alguna
 * celda confirmada por el servidor ANTES de empezar la lectura no trae el
 * valor confirmado. Pasa cuando Google no responde y el backend sirve su
 * ultima copia buena. Aplicarla "borraba" celdas recien llenadas, que
 * reaparecian con la siguiente lectura buena.
 */
export const lecturaObsoleta = (rows, hoja, inicioLectura) =>
  colaGuardado.confirmadasDeHoja(hoja).some(c => {
    if (c.ts >= inicioLectura) return false; // la lectura pudo empezar antes de guardarse
    if (colaGuardado.protegida(hoja, c.fila, c.dia, Infinity)) return false; // sigue cambiando: manda la cola
    const fila = (rows || [])[c.fila - 1];
    if (!fila) return false;
    return valorACodigo(String(fila[4 + c.dia] || '').trim()) !== valorACodigo(c.valor);
  });

/**
 * Cambios que hicieron OTROS usuarios (tiempo real). Nunca pisa lo que este
 * equipo tiene en la cola de guardado (pendiente, en vuelo o confirmado
 * despues de `inicioLectura`).
 * @returns {{ turnos: object|null, textos: object }} turnos = null si no hubo cambios
 */
export const deltaRemoto = (rows, todos, actual, hoja, totalDias, inicioLectura) => {
  let nuevos = null;
  const textos = {};
  for (const emp of todos) {
    const c = rows[emp.id] || [];
    const tx = {};
    for (let d = 1; d <= totalDias; d++) {
      const texto = String(c[4 + d] || '').trim();
      tx[d] = texto;
      const remoto = valorACodigo(texto);
      if ((actual[emp.id]?.[d] || '') === remoto) continue;
      if (colaGuardado.protegida(hoja, emp.fila, d, inicioLectura)) continue;
      if (!nuevos) nuevos = { ...actual };
      nuevos[emp.id] = { ...nuevos[emp.id], [d]: remoto };
    }
    textos[emp.id] = tx;
  }
  return { turnos: nuevos, textos };
};
