// src/components/ocr/services/tiempoReal.js
// ============================================================
// ESCUCHA DE CAMBIOS EN TIEMPO REAL (PC y movil)
// ------------------------------------------------------------
// Long-poll contra /sheets/estado-cambios: el backend retiene la peticion
// hasta que alguien escribe en el rol y responde al instante (< 0.5 s).
// Con un backend sin long-poll (version anterior) responde enseguida y el
// bucle cae a una consulta cada 2 s.
// La escucha se pausa con la pagina oculta y al volver revisa de inmediato.
// ============================================================

import { apiClient } from './apiClient';

const ESPERA_LONG_POLL = 20;     // segundos que el backend retiene la peticion
const INTERVALO_MINIMO = 2000;   // si el backend responde al instante sin cambios
const ESPERA_ERROR = 4000;

const dormir = (ms, signal) => new Promise((resolve) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
});

const esperarVisible = (signal) => new Promise((resolve) => {
  if (document.visibilityState === 'visible' || signal?.aborted) return resolve();
  const h = () => {
    if (document.visibilityState === 'visible') {
      document.removeEventListener('visibilitychange', h);
      resolve();
    }
  };
  document.addEventListener('visibilitychange', h);
  signal?.addEventListener('abort', () => { document.removeEventListener('visibilitychange', h); resolve(); }, { once: true });
});

/**
 * Llama a `onCambio()` cada vez que el rol de `hoja` cambia en el servidor.
 * `onCambio` puede ser async: mientras corre no se vuelve a consultar.
 * @returns {() => void} funcion para detener la escucha.
 */
export function escucharCambios(hoja, onCambio) {
  const ctrl = new AbortController();
  const { signal } = ctrl;
  let token = '';

  const bucle = async () => {
    while (!signal.aborted) {
      await esperarVisible(signal);
      if (signal.aborted) break;
      const inicio = Date.now();
      let nuevo = '';
      try {
        const r = await apiClient.getEstadoCambios(hoja, token, token ? ESPERA_LONG_POLL : 0, signal);
        nuevo = r?.token || '';
      } catch (e) {
        if (signal.aborted) break;
        await dormir(ESPERA_ERROR, signal);
        continue;
      }
      if (signal.aborted) break;
      if (nuevo && token && nuevo !== token) {
        token = nuevo;
        try { await onCambio(); } catch (e) { console.warn('[tiempo real]', e?.message || e); }
      } else {
        if (nuevo) token = nuevo;
        // Respuesta inmediata sin cambios -> backend sin long-poll: no saturar.
        const dur = Date.now() - inicio;
        if (dur < INTERVALO_MINIMO) await dormir(INTERVALO_MINIMO - dur, signal);
      }
    }
  };

  // Al volver a la pagina, el long-poll pudo quedar cortado: revisar ya.
  bucle();
  return () => ctrl.abort();
}

export default escucharCambios;
