// src/components/ui/Diferido.jsx
// Carga diferida: el codigo de un modal o panel se descarga recien cuando se
// abre por primera vez (no al entrar a la app). Despues queda en cache.
//
//   const ModalX = diferido(() => import('./ModalX'));
//   <Diferido abierto={verX}><ModalX isOpen onClose={...} /></Diferido>

import React, { Suspense, lazy } from 'react';

/** Si la descarga falla dos veces (sin red, o la app se actualizo y el archivo
 *  viejo ya no existe) se muestra este aviso en lugar de tumbar toda la app. */
const FalloCarga = ({ onClose }) => (
  <div className="fixed inset-0 z-[900] grid place-items-center bg-slate-900/40 p-4 modal-fondo" role="alertdialog" aria-labelledby="fallo-carga-titulo">
    <div className="w-full max-w-sm rounded-2xl bg-white p-5 text-center shadow-xl">
      <p id="fallo-carga-titulo" className="text-[15px] font-bold text-slate-900">No se pudo abrir esta sección</p>
      <p className="mt-1 text-[13px] text-slate-600">Puede ser la conexión o una actualización reciente del sistema. Recargue la página para continuar.</p>
      <div className="mt-4 flex justify-center gap-2">
        {onClose && <button type="button" onClick={onClose} className="h-10 rounded-lg border border-slate-200 px-4 text-[13px] font-semibold text-slate-700 hover:bg-slate-50">Cerrar</button>}
        <button type="button" onClick={() => window.location.reload()} className="h-10 rounded-lg bg-emerald-700 px-4 text-[13px] font-bold text-white hover:bg-emerald-800">Recargar</button>
      </div>
    </div>
  </div>
);

/** React.lazy con reintento: si falla la descarga (red movil), reintenta una vez. */
export const diferido = (importar) => lazy(() => importar()
  .catch(() => new Promise((ok) => setTimeout(ok, 800)).then(importar))
  .catch(() => ({ default: FalloCarga })));

/** Precarga sin mostrar (p. ej. al pasar el mouse por un boton). */
export const precargar = (importar) => { importar().catch(() => {}); };

const Cargando = () => (
  <div className="fixed inset-0 z-[900] grid place-items-center bg-slate-900/20 modal-fondo" role="status" aria-label="Cargando">
    <span className="w-10 h-10 rounded-full border-4 border-white/50 border-t-emerald-500 animate-spin" />
  </div>
);

/** Monta a `children` solo si `abierto`, con un indicador mientras descarga. */
const Diferido = ({ abierto = true, children, fallback = <Cargando /> }) => (
  abierto ? <Suspense fallback={fallback}>{children}</Suspense> : null
);

export default Diferido;
