// src/components/ocr/services/colaGuardado.js
// ============================================================
// COLA DE GUARDADO DE CELDAS DEL ROL (PC y movil)
// ------------------------------------------------------------
// Garantias:
//  1. NINGUN cambio se descarta: cada cambio queda en la cola hasta que el
//     backend confirma que se escribio en la hoja. Si falla la red se
//     reintenta solo (1s, 2s, 4s ... max 20s) y al volver la conexion.
//  2. TODOS los cambios, en orden: si una celda cambia 10 veces en 2
//     segundos, la hoja recibe los 10 valores en ese mismo orden (el Apps
//     Script procesa el lote en orden) y termina con el ultimo. Solo hay un
//     envio en vuelo a la vez, asi un cambio nunca adelanta a uno anterior.
//  3. Por lotes: los cambios pendientes de una pestana viajan juntos en una
//     sola llamada (guardarLoteCeldas), no una peticion por toque.
//  4. Sobrevive a recargas y cierres: lo pendiente se guarda en localStorage y
//     se reenvia al volver a abrir el sistema. Al ocultar la pagina se intenta
//     un envio con `keepalive` y, si quedan cambios, el navegador avisa antes
//     de cerrar.
//  5. Cada celda lleva el DNI de su fila: el Apps Script (v14.2) verifica que
//     la fila siga siendo de esa persona antes de escribir.
// ============================================================

import { apiClient } from './apiClient';

const STORAGE_KEY = 'ocr_cola_guardado_v3';
const DEBOUNCE_MS = 80;
const MAX_LOTE = 250;
const MAX_ESPERA_REINTENTO = 20000;
const VIDA_PENDIENTE_MS = 7 * 24 * 3600 * 1000; // pendientes de mas de 7 dias se descartan
const PROTECCION_CONFIRMADA_MS = 60000;
const LATIDO_PESTANA_MS = 4000;

const columnaLetra = (numero) => {
  let letra = ''; let n = numero;
  while (n >= 0) { letra = String.fromCharCode(65 + (n % 26)) + letra; n = Math.floor(n / 26) - 1; }
  return letra;
};

/** Columna de la hoja para un dia del mes (dia 1 -> F). */
export const columnaDeDia = (dia) => columnaLetra(4 + Number(dia));

const clave = (hoja, fila, dia) => `${hoja}|${fila}|${dia}`;

const idPestana = (() => {
  try { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`; }
  catch { return 'tab'; }
})();

class ColaGuardado {
  constructor() {
    this.pendientes = [];          // cambios EN ORDEN: {k, hoja, fila, dia, valor, dni, seq, ts}
    this.confirmadas = new Map();  // clave -> {valor, ts}
    this.enVuelo = null;           // Set de seq en vuelo
    this.clavesEnVuelo = null;     // Set de claves en vuelo
    this.seq = 0;
    this.fallos = 0;
    this.timer = null;
    this.timerEn = 0;
    this.error = null;
    this.ultimoOk = 0;
    this.listeners = new Set();
    this.listenersFallo = new Set();
    this.listenersConfirmado = new Set();
    this.esperandoVacio = [];
    this._adoptarHuerfanas();
    this._instalarEventos();
    if (this.pendientes.length) this._programar(1500);
  }

  // ----------------------------------------------------------
  // API publica
  // ----------------------------------------------------------

  /**
   * Encola cambios de celdas (en el orden recibido).
   * @param {Array<{hoja:string, fila:number, dia:number, valor:string, dni?:string}>} celdas
   *        `valor` es el TEXTO que va a la hoja (ej. "MAÑANA"), '' borra.
   */
  encolar(celdas) {
    const lista = Array.isArray(celdas) ? celdas : [celdas];
    let alguna = false;
    for (const c of lista) {
      if (!c || !c.hoja || !c.fila || !c.dia) continue;
      const k = clave(c.hoja, c.fila, c.dia);
      this.pendientes.push({
        k, hoja: c.hoja, fila: Number(c.fila), dia: Number(c.dia),
        valor: String(c.valor ?? ''), dni: String(c.dni || '').trim(),
        seq: ++this.seq, ts: Date.now(),
      });
      this.confirmadas.delete(k);
      alguna = true;
    }
    if (!alguna) return;
    this._persistir();
    this._notificar();
    this._programar(DEBOUNCE_MS);
  }

  /** Quita de la cola los cambios aun no enviados de una celda (otra via ya escribio su valor definitivo). */
  descartar(hoja, fila, dia) {
    const k = clave(hoja, fila, dia);
    const antes = this.pendientes.length;
    this.pendientes = this.pendientes.filter(e => e.k !== k || (this.enVuelo && this.enVuelo.has(e.seq)));
    if (this.pendientes.length !== antes) { this._persistir(); this._notificar(); }
  }

  estaPendiente(hoja, fila, dia) {
    const k = clave(hoja, fila, dia);
    return this.pendientes.some(e => e.k === k);
  }

  /**
   * true si el valor local de la celda NO debe ser pisado por una lectura
   * remota iniciada en `desdeMs`: tiene cambios pendientes o en vuelo, o se
   * confirmo despues de que esa lectura empezara.
   */
  protegida(hoja, fila, dia, desdeMs = 0) {
    const k = clave(hoja, fila, dia);
    if (this.clavesEnVuelo && this.clavesEnVuelo.has(k)) return true;
    if (this.pendientes.some(e => e.k === k)) return true;
    const conf = this.confirmadas.get(k);
    return !!conf && conf.ts >= desdeMs;
  }

  /** Valor final pendiente de cada celda de una pestana: [{fila, dia, valor}]. */
  pendientesDeHoja(hoja) {
    const ultimo = new Map();
    for (const e of this.pendientes) if (e.hoja === hoja) ultimo.set(e.k, { fila: e.fila, dia: e.dia, valor: e.valor });
    return [...ultimo.values()];
  }

  /** Celdas de una pestana confirmadas en el ultimo minuto: [{fila, dia, valor, ts}]. */
  confirmadasDeHoja(hoja) {
    const res = [];
    const prefijo = `${hoja}|`;
    for (const [k, c] of this.confirmadas) {
      if (!k.startsWith(prefijo)) continue;
      const [, fila, dia] = k.split('|');
      res.push({ fila: Number(fila), dia: Number(dia), valor: c.valor, ts: c.ts });
    }
    return res;
  }

  get estado() {
    return {
      pendientes: this.pendientes.length,
      enviando: !!this.enVuelo,
      error: this.error,
      ultimoOk: this.ultimoOk,
    };
  }

  /** fn(estado) en cada cambio. Devuelve la funcion para desuscribirse. */
  suscribir(fn) {
    this.listeners.add(fn);
    try { fn(this.estado); } catch { /* noop */ }
    return () => this.listeners.delete(fn);
  }

  /** fn(celdas, motivo): cambios que NO se pudieron guardar (definitivo). */
  alFallar(fn) {
    this.listenersFallo.add(fn);
    return () => this.listenersFallo.delete(fn);
  }

  /** fn(celdas): cambios confirmados en la hoja. */
  alConfirmar(fn) {
    this.listenersConfirmado.add(fn);
    return () => this.listenersConfirmado.delete(fn);
  }

  /**
   * Envia ya todo lo pendiente y espera a que se confirme.
   * @returns {Promise<boolean>} true si la cola quedo vacia.
   */
  async vaciar(timeoutMs = 90000) {
    if (!this.pendientes.length && !this.enVuelo) return true;
    this.fallos = 0;
    this._programar(0);
    return new Promise((resolve) => {
      const fin = (ok) => { clearTimeout(t); resolve(ok); };
      const t = setTimeout(() => {
        this.esperandoVacio = this.esperandoVacio.filter(f => f !== fin);
        resolve(false);
      }, timeoutMs);
      this.esperandoVacio.push(fin);
    });
  }

  // ----------------------------------------------------------
  // Envio
  // ----------------------------------------------------------

  _programar(ms) {
    const cuando = Date.now() + ms;
    // Si ya hay un envio programado igual o mas pronto se respeta; si el
    // programado es mas tarde (espera de reintento), se adelanta.
    if (this.timer) {
      if (this.timerEn <= cuando) return;
      clearTimeout(this.timer);
    }
    this.timerEn = cuando;
    this.timer = setTimeout(() => { this.timer = null; this._enviar(); }, ms);
  }

  async _enviar({ keepalive = false } = {}) {
    if (this.enVuelo || !this.pendientes.length) { this._resolverEspera(); return; }
    if (!apiClient.getToken()) {
      this.error = 'Sesion cerrada: los cambios se enviaran al volver a ingresar';
      this._notificar();
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.error = 'Sin conexion: los cambios se guardaran al reconectar';
      this._notificar();
      return; // el evento 'online' reanuda
    }

    // Lote: los primeros cambios de la cola, EN ORDEN, mientras sean de la
    // misma pestana (asi nunca se adelanta un cambio posterior).
    const hoja = this.pendientes[0].hoja;
    const lote = [];
    for (const e of this.pendientes) {
      if (e.hoja !== hoja || lote.length >= MAX_LOTE) break;
      lote.push({ ...e });
    }
    this.enVuelo = new Set(lote.map(e => e.seq));
    this.clavesEnVuelo = new Set(lote.map(e => e.k));
    this._notificar();

    const quitarDelLote = () => {
      this.pendientes = this.pendientes.filter(e => !this.enVuelo.has(e.seq));
    };

    let espera = 0;
    try {
      const res = await apiClient.post('/sheets/write', {
        accion: 'guardarLoteCeldas',
        hoja,
        celdas: lote.map(e => ({
          fila: e.fila, columna: columnaDeDia(e.dia), valor: e.valor,
          ...(e.dni ? { dni: e.dni } : {}),
        })),
      }, { _timeout: 70000, ...(keepalive ? { keepalive: true } : {}) });

      const noUbicadas = new Set((res?.noUbicadas || []).map(n => `${n.fila}|${n.columna}`));
      const confirmadas = [], fallidas = [];
      const ahora = Date.now();
      // Celdas que el usuario siguio cambiando mientras este lote viajaba: su
      // valor confirmado ya es intermedio (lo final esta en la cola), asi que
      // no se anota como "confirmado" (la cola ya las protege).
      const siguenPendientes = new Set(this.pendientes.filter(e => !this.enVuelo.has(e.seq)).map(e => e.k));
      for (const e of lote) {
        if (noUbicadas.has(`${e.fila}|${columnaDeDia(e.dia)}`)) { fallidas.push(e); continue; }
        if (!siguenPendientes.has(e.k)) this.confirmadas.set(e.k, { valor: e.valor, ts: ahora });
        confirmadas.push(e);
      }
      quitarDelLote();
      this.fallos = 0;
      this.error = null;
      this.ultimoOk = ahora;
      if (confirmadas.length) this._emitir(this.listenersConfirmado, confirmadas);
      if (fallidas.length) {
        this._emitir(this.listenersFallo, fallidas,
          'La fila de esta persona cambio en la hoja (se movio o se dio de baja). Recargue el rol.');
      }
    } catch (err) {
      const status = err?.status;
      const definitivo = [400, 404, 422].includes(status)
        || (status === 403 && err?.code !== 'NOT_AUTHENTICATED');
      if (definitivo) {
        // El servidor rechazo el cambio (sin permiso, hoja invalida): reintentar
        // no sirve. Se informa para que la pantalla vuelva al valor real.
        quitarDelLote();
        this.error = null;
        this._emitir(this.listenersFallo, lote, err?.message || 'El servidor rechazo el cambio');
      } else if (err?.code === 'NOT_AUTHENTICATED') {
        this.error = 'Sesion vencida: vuelva a ingresar para guardar los cambios pendientes';
        espera = 15000;
      } else {
        // Se reenviara el MISMO lote en el mismo orden.
        this.fallos++;
        espera = Math.min(MAX_ESPERA_REINTENTO, 1000 * 2 ** (this.fallos - 1));
        this.error = 'Sin confirmacion del servidor, reintentando...';
      }
    } finally {
      this.enVuelo = null;
      this.clavesEnVuelo = null;
      this._persistir();
      this._notificar();
      if (this.pendientes.length) this._programar(espera);
      else this._resolverEspera();
    }
  }

  _resolverEspera() {
    if (this.pendientes.length || this.enVuelo) return;
    const fs = this.esperandoVacio; this.esperandoVacio = [];
    fs.forEach(f => f(true));
  }

  _emitir(set, ...args) {
    set.forEach(fn => { try { fn(...args); } catch (e) { console.error(e); } });
  }

  _notificar() {
    const lim = Date.now() - PROTECCION_CONFIRMADA_MS;
    for (const [k, c] of this.confirmadas) if (c.ts < lim) this.confirmadas.delete(k);
    const e = this.estado;
    this.listeners.forEach(fn => { try { fn(e); } catch { /* noop */ } });
  }

  // ----------------------------------------------------------
  // Persistencia (por pestana del navegador)
  // ----------------------------------------------------------
  // Cada pestana guarda sus pendientes bajo su propio id con un latido. Al
  // abrir, solo se adoptan los de pestanas MUERTAS (sin latido reciente): asi
  // dos pestanas abiertas no se reenvian cambios entre si.

  _leerStorage() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {}; }
    catch { return {}; }
  }

  _persistir() {
    try {
      const todo = this._leerStorage();
      if (this.pendientes.length) todo[idPestana] = { latido: Date.now(), celdas: this.pendientes };
      else delete todo[idPestana];
      if (Object.keys(todo).length) localStorage.setItem(STORAGE_KEY, JSON.stringify(todo));
      else localStorage.removeItem(STORAGE_KEY);
    } catch { /* almacenamiento lleno o bloqueado: la cola en memoria sigue */ }
  }

  _adoptarHuerfanas() {
    try {
      const todo = this._leerStorage();
      const ahora = Date.now();
      const adoptados = [];
      let cambio = false;
      for (const [id, reg] of Object.entries(todo)) {
        if (id === idPestana) continue;
        if (reg && ahora - (reg.latido || 0) < LATIDO_PESTANA_MS * 3) continue; // pestana viva
        for (const e of (reg?.celdas || [])) {
          if (!e?.hoja || ahora - (e.ts || 0) > VIDA_PENDIENTE_MS) continue;
          adoptados.push(e);
        }
        delete todo[id];
        cambio = true;
      }
      if (adoptados.length) {
        // Orden cronologico original; van ANTES de lo nuevo de esta pestana.
        adoptados.sort((a, b) => (a.ts - b.ts) || (a.seq - b.seq));
        const previos = adoptados.map(e => ({ ...e, k: clave(e.hoja, e.fila, e.dia), seq: ++this.seq }));
        this.pendientes = [...previos, ...this.pendientes];
      }
      if (cambio) {
        if (this.pendientes.length) todo[idPestana] = { latido: ahora, celdas: this.pendientes };
        if (Object.keys(todo).length) localStorage.setItem(STORAGE_KEY, JSON.stringify(todo));
        else localStorage.removeItem(STORAGE_KEY);
      }
      // Version anterior de la cola (v2): adoptar sus pendientes una sola vez.
      const v2 = localStorage.getItem('ocr_cola_guardado_v2');
      if (v2) {
        localStorage.removeItem('ocr_cola_guardado_v2');
        const reg = JSON.parse(v2) || {};
        const viejos = Object.values(reg).flatMap(r => r?.celdas || [])
          .filter(e => e?.hoja && ahora - (e.ts || 0) <= VIDA_PENDIENTE_MS)
          .sort((a, b) => a.ts - b.ts)
          .map(e => ({ ...e, k: clave(e.hoja, e.fila, e.dia), seq: ++this.seq }));
        if (viejos.length) { this.pendientes = [...viejos, ...this.pendientes]; this._persistir(); }
      }
    } catch { /* noop */ }
  }

  _instalarEventos() {
    if (typeof window === 'undefined') return;
    window.addEventListener('online', () => { this.fallos = 0; this.error = null; this._notificar(); this._programar(0); });
    // Al volver a la app (movil): reintentar de inmediato.
    document.addEventListener('visibilitychange', () => {
      if (!this.pendientes.length) return;
      if (document.visibilityState === 'visible') { this.fallos = 0; this._programar(0); }
      else if (!this.enVuelo) this._enviar({ keepalive: true });
    });
    window.addEventListener('pagehide', () => {
      if (this.pendientes.length && !this.enVuelo) this._enviar({ keepalive: true });
      this._persistir();
    });
    window.addEventListener('beforeunload', (e) => {
      if (!this.pendientes.length && !this.enVuelo) return;
      this._persistir();
      e.preventDefault();
      e.returnValue = 'Hay cambios del rol que aun se estan guardando.';
      return e.returnValue;
    });
    // Latido: mantiene "viva" esta pestana mientras tenga pendientes.
    setInterval(() => { if (this.pendientes.length) this._persistir(); }, LATIDO_PESTANA_MS);
    // Otra pestana pudo morir con pendientes: adoptarlos.
    setInterval(() => {
      const antes = this.pendientes.length;
      this._adoptarHuerfanas();
      if (this.pendientes.length !== antes) { this._notificar(); this._programar(DEBOUNCE_MS); }
    }, 30000);
  }
}

export const colaGuardado = new ColaGuardado();
export default colaGuardado;
