// src/components/ui/Diferido.jsx
// Carga diferida: el codigo de un modal o panel se descarga recien cuando se
// abre por primera vez (no al entrar a la app). Despues queda en cache.
//
//   const ModalX = diferido(() => import('./ModalX'));
//   <Diferido abierto={verX}><ModalX isOpen onClose={...} /></Diferido>

import React, { Suspense, lazy } from 'react';

/** React.lazy con reintento: si falla la descarga (red movil), reintenta una vez. */
export const diferido = (importar) => lazy(() => importar().catch(() =>
  new Promise((ok) => setTimeout(ok, 800)).then(importar)));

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
