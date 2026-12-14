// src/components/ui/ModalBase.jsx
// Modal unico y responsive para toda la app.
//  - Celular: hoja que sube desde abajo (o pantalla completa con `pantallaCompleta`),
//    respeta el notch y la barra de gestos (safe-area), cuerpo con scroll propio.
//  - PC/tablet (>= 640px): tarjeta centrada con el ancho indicado en `ancho`.
//  - Cabecera y pie fijos; Escape y tocar el fondo cierran (salvo `bloqueado`).
//  - Varios modales abiertos: Escape cierra solo el de arriba y el scroll del
//    fondo queda bloqueado hasta cerrar el ultimo.

import React, { useEffect, useId, useState, forwardRef } from 'react';
import { X, Eye, EyeOff } from 'lucide-react';

const COLOR = '#188C5D';
const pila = [];

/** Clases compartidas para formularios dentro de los modales. */
export const claseLabel = 'block text-[11px] font-bold text-slate-500 uppercase tracking-wide mb-1.5';
export const claseInput = 'w-full h-12 sm:h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-[15px] sm:text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/25 focus:border-emerald-500 transition disabled:bg-slate-50 disabled:text-slate-400';
export const claseBotonPrimario = 'h-12 sm:h-11 px-5 rounded-xl text-white text-[15px] sm:text-sm font-bold flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition disabled:opacity-50 disabled:active:scale-100';
export const claseBotonSecundario = 'h-12 sm:h-11 px-5 rounded-xl bg-slate-100 text-slate-700 text-[15px] sm:text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.98] hover:bg-slate-200 transition disabled:opacity-50';
export const COLOR_MODAL = COLOR;

/**
 * Campo de contrasena con boton mostrar/ocultar (40px, facil de tocar).
 * `visible`/`onVisible` opcionales para compartir el estado entre campos.
 */
export const CampoClave = forwardRef(function CampoClave(
  { id, value, onChange, placeholder, autoComplete = 'current-password', disabled, error, visible, onVisible, mono = false, icono: Icono = null, className = '', ...resto },
  ref,
) {
  const [verLocal, setVerLocal] = useState(false);
  const ver = visible ?? verLocal;
  const alternar = () => (onVisible ? onVisible(!ver) : setVerLocal(!ver));
  return (
    <div className="relative">
      {Icono && <Icono className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />}
      <input
        ref={ref}
        id={id}
        type={ver ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        autoComplete={autoComplete}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        disabled={disabled}
        aria-invalid={!!error}
        className={`${claseInput} pr-12 ${Icono ? 'pl-10' : ''} ${mono ? 'font-mono' : ''} ${error ? 'border-red-300 focus:ring-red-500/20 focus:border-red-400' : ''} ${className}`}
        {...resto}
      />
      <button
        type="button"
        onClick={alternar}
        disabled={disabled}
        tabIndex={-1}
        aria-label={ver ? 'Ocultar contraseña' : 'Mostrar contraseña'}
        className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 grid place-items-center rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 disabled:opacity-40"
      >
        {ver ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
      </button>
    </div>
  );
});

/** Barra de seguridad de una contrasena nueva (0..4). */
export const nivelClave = (clave = '') => {
  let n = 0;
  if (clave.length >= 6) n++;
  if (clave.length >= 10) n++;
  if (/[A-Za-z]/.test(clave) && /\d/.test(clave)) n++;
  if (/[^A-Za-z0-9]/.test(clave) || (/[a-z]/.test(clave) && /[A-Z]/.test(clave))) n++;
  return clave ? Math.max(1, n) : 0;
};
export const MedidorClave = ({ clave }) => {
  const n = nivelClave(clave);
  if (!clave) return null;
  const textos = ['', 'Débil', 'Aceptable', 'Buena', 'Muy segura'];
  const colores = ['', 'bg-red-500', 'bg-amber-500', 'bg-emerald-500', 'bg-emerald-600'];
  return (
    <div className="mt-2 flex items-center gap-2" aria-live="polite">
      <div className="flex-1 grid grid-cols-4 gap-1">
        {[1, 2, 3, 4].map(i => <span key={i} className={`h-1.5 rounded-full ${i <= n ? colores[n] : 'bg-slate-200'}`} />)}
      </div>
      <span className="text-[12px] font-bold text-slate-500 w-20 text-right">{textos[n]}</span>
    </div>
  );
};

/** Aviso de error / exito dentro de un modal. */
export const Aviso = ({ tipo = 'error', children }) => (
  <div role={tipo === 'error' ? 'alert' : 'status'}
    className={`p-3 rounded-xl border text-[14px] sm:text-sm font-semibold flex items-start gap-2 ${tipo === 'error' ? 'bg-red-50 border-red-200 text-red-700' : tipo === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
    <span className={`mt-1.5 w-1.5 h-1.5 rounded-full flex-shrink-0 ${tipo === 'error' ? 'bg-red-500' : tipo === 'ok' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
    <span className="flex-1">{children}</span>
  </div>
);

const ModalBase = ({
  abierto = true,
  onClose,
  titulo,
  subtitulo,
  icono: Icono = null,
  ancho = 'sm:max-w-md',
  variante = 'color',          // 'color' (cabecera verde) | 'claro' (cabecera blanca)
  tono = 'verde',              // con variante 'color': 'verde' | 'rojo' (avisos)
  children,
  pie = null,
  z = 'z-[500]',
  cerrarConFondo = true,
  bloqueado = false,           // impide cerrar mientras se guarda
  pantallaCompleta = false,    // en celular ocupa toda la pantalla
  cuerpoClassName = 'p-4 sm:p-5',
  fondoCuerpo = 'bg-white',
  accionesCabecera = null,
}) => {
  const id = useId();

  useEffect(() => {
    if (!abierto) return undefined;
    pila.push(id);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      const i = pila.lastIndexOf(id);
      if (i >= 0) pila.splice(i, 1);
      if (!pila.length) document.body.style.overflow = prev === 'hidden' ? '' : prev;
    };
  }, [abierto, id]);

  useEffect(() => {
    if (!abierto) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && pila[pila.length - 1] === id && !bloqueado) onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [abierto, id, bloqueado, onClose]);

  if (!abierto) return null;

  const cerrar = () => { if (!bloqueado) onClose?.(); };
  const enColor = variante === 'color';

  return (
    <div className={`fixed inset-0 ${z} flex items-end sm:items-center justify-center sm:p-4`}>
      <div className="absolute inset-0 bg-slate-900/55 backdrop-blur-[2px] modal-fondo" onClick={cerrarConFondo ? cerrar : undefined} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titulo ? `${id}-t` : undefined}
        className={`relative w-full ${ancho} bg-white shadow-2xl flex flex-col overflow-hidden modal-panel
          ${pantallaCompleta
            ? 'h-[100dvh] sm:h-auto sm:max-h-[90vh] rounded-none sm:rounded-2xl'
            : 'max-h-[92dvh] sm:max-h-[90vh] rounded-t-[28px] sm:rounded-2xl'}`}
        onClick={(e) => e.stopPropagation()}
      >
        {titulo && (
          <div
            className={`relative flex-shrink-0 px-4 sm:px-5 pb-3.5 flex items-start gap-3
              ${pantallaCompleta ? 'pt-[max(env(safe-area-inset-top),14px)] sm:pt-4' : 'pt-5 sm:pt-4'}
              ${enColor ? 'text-white' : 'text-slate-900 border-b border-slate-100'}`}
            style={enColor ? { background: tono === 'rojo' ? 'linear-gradient(150deg, #dc2626 0%, #991b1b 100%)' : `linear-gradient(150deg, ${COLOR} 0%, #12704a 100%)` } : undefined}
          >
            {!pantallaCompleta && (
              <span className={`sm:hidden absolute top-2 left-1/2 -translate-x-1/2 w-10 h-1.5 rounded-full ${enColor ? 'bg-white/40' : 'bg-slate-200'}`} aria-hidden="true" />
            )}
            {Icono && (
              <span className={`w-10 h-10 rounded-xl grid place-items-center flex-shrink-0 ${enColor ? 'bg-white/15' : 'bg-emerald-50 text-emerald-700'}`}>
                <Icono className="w-5 h-5" />
              </span>
            )}
            <div className="min-w-0 flex-1 pt-0.5">
              <h2 id={`${id}-t`} className="text-[17px] sm:text-base font-extrabold leading-tight truncate">{titulo}</h2>
              {subtitulo && <p className={`text-[13px] sm:text-xs mt-0.5 truncate ${enColor ? 'text-white/75' : 'text-slate-500'}`}>{subtitulo}</p>}
            </div>
            {accionesCabecera}
            {onClose && (
              <button
                type="button"
                onClick={cerrar}
                disabled={bloqueado}
                aria-label="Cerrar"
                className={`w-10 h-10 -mr-1.5 -mt-0.5 grid place-items-center rounded-full flex-shrink-0 transition disabled:opacity-40 ${enColor ? 'hover:bg-white/15 active:bg-white/25' : 'text-slate-400 hover:bg-slate-100 active:bg-slate-200'}`}
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        )}

        <div className={`flex-1 min-h-0 overflow-y-auto overscroll-contain ${fondoCuerpo} ${cuerpoClassName} ${pie ? '' : 'pb-[max(env(safe-area-inset-bottom),16px)] sm:pb-5'}`}>
          {children}
        </div>

        {pie && (
          <div className="flex-shrink-0 border-t border-slate-100 bg-white px-4 sm:px-5 pt-3 pb-[max(env(safe-area-inset-bottom),12px)] sm:pb-3">
            {pie}
          </div>
        )}
      </div>
    </div>
  );
};

export default ModalBase;
