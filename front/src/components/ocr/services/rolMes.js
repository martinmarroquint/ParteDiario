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

// DNI de la cuenta: el campo dni o, si falta, el usuario de ingreso cuando
// es un DNI (8 digitos). Cuentas antiguas tipo "jgarcia" no tienen DNI.
const dniDeCuenta = (u) => {
  const dni = String(u?.dni || '').trim();
  if (dni) return dni;
  const usuario = String(u?.usuario || '').trim();
  return /^\d{8}$/.test(usuario) ? usuario : '';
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
  if (dniUsuario && dniFila) return dniUsuario === dniFila;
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
export const leerCeldasModificadas = async (hoja) => {
  try {
    return parsearCeldasModificadas(await readSheet(HOJA_CELDA_MODIFICADA, 'A:H'), hoja);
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
