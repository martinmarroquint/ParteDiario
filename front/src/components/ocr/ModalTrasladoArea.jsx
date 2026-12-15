// src/components/ocr/ModalTrasladoArea.jsx
// Trasladar una o varias personas a otra area.
// Reemplaza al antiguo select de la columna "Area": el traslado es poco
// frecuente y tiene consecuencias, por eso es una accion deliberada
// (elegir destino + confirmar) y no un control abierto en cada fila.

import React, { useMemo, useState, useEffect, useRef } from 'react';
import { ArrowRightLeft, Search, Check, Loader2, X } from 'lucide-react';
import ModalBase, { claseLabel, claseBotonPrimario, claseBotonSecundario, COLOR_MODAL } from '../ui/ModalBase';

const ModalTrasladoArea = ({ personas = [], areas = [], onConfirmar, onClose }) => {
  const [busqueda, setBusqueda] = useState('');
  const [destino, setDestino] = useState('');
  const [guardando, setGuardando] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  // Si todas las personas estan en la misma area, esa no se ofrece como destino.
  const areasOrigen = useMemo(() => [...new Set(personas.map(p => p.area || 'Sin área'))], [personas]);
  const areaUnica = areasOrigen.length === 1 ? areasOrigen[0] : null;

  const opciones = useMemo(() => {
    const t = busqueda.trim().toLowerCase();
    return areas
      .filter(a => a && a !== 'TODAS' && a !== areaUnica)
      .filter(a => !t || a.toLowerCase().includes(t));
  }, [areas, busqueda, areaUnica]);

  const confirmar = async () => {
    if (!destino || guardando) return;
    setGuardando(true);
    try {
      await onConfirmar(destino);
      onClose();
    } finally {
      setGuardando(false);
    }
  };

  const varias = personas.length > 1;

  return (
    <ModalBase
      onClose={onClose}
      bloqueado={guardando}
      titulo={varias ? `Trasladar ${personas.length} personas` : 'Trasladar a otra área'}
      subtitulo={varias ? `Desde: ${areasOrigen.join(', ')}` : personas[0]?.nombre}
      icono={ArrowRightLeft}
      ancho="sm:max-w-md"
      z="z-[550]"
      pie={(
        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={guardando} className={`${claseBotonSecundario} flex-1 sm:flex-none`}>Cancelar</button>
          <button type="button" onClick={confirmar} disabled={guardando || !destino}
            className={`${claseBotonPrimario} flex-[2] sm:flex-none sm:ml-auto`} style={{ backgroundColor: COLOR_MODAL }}>
            {guardando
              ? <><Loader2 className="w-4 h-4 animate-spin" /> Trasladando...</>
              : <><ArrowRightLeft className="w-4 h-4" /> Confirmar traslado</>}
          </button>
        </div>
      )}
    >
      <div className="space-y-4">
        {/* Origen -> destino */}
        <div className="flex items-center gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200 text-sm">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">Área actual</p>
            <p className="font-semibold text-slate-700 truncate" title={areasOrigen.join(', ')}>
              {areaUnica || `${areasOrigen.length} áreas`}
            </p>
          </div>
          <ArrowRightLeft className="w-4 h-4 text-slate-400 flex-shrink-0" />
          <div className="min-w-0 flex-1 text-right">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">Destino</p>
            <p className={`font-semibold truncate ${destino ? 'text-emerald-700' : 'text-slate-300'}`} title={destino}>
              {destino || 'Elija un área'}
            </p>
          </div>
        </div>

        {varias && (
          <div className="max-h-24 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
            {personas.map(p => (
              <div key={p.id} className="px-3 py-1.5 text-xs flex items-center gap-2">
                <span className="font-mono font-semibold text-slate-500 w-12 flex-shrink-0">{p.grado}</span>
                <span className="truncate text-slate-700">{p.nombre}</span>
              </div>
            ))}
          </div>
        )}

        <div>
          <label htmlFor="traslado-buscar" className={claseLabel}>Área de destino</label>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            <input
              id="traslado-buscar"
              ref={inputRef}
              value={busqueda}
              onChange={e => setBusqueda(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && opciones.length === 1) setDestino(opciones[0]); }}
              placeholder="Buscar área..."
              autoComplete="off"
              className="w-full h-10 pl-9 pr-9 rounded-xl border border-slate-200 bg-white text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/25 focus:border-emerald-500"
            />
            {busqueda && (
              <button type="button" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-slate-200" role="listbox">
            {opciones.length === 0 ? (
              <p className="px-3 py-4 text-xs text-slate-400 text-center">Sin resultados</p>
            ) : opciones.map(a => {
              const sel = a === destino;
              return (
                <button key={a} type="button" role="option" aria-selected={sel}
                  onClick={() => setDestino(a)}
                  className={`w-full text-left px-3 py-2 text-sm flex items-center justify-between gap-2 transition-colors ${
                    sel ? 'bg-emerald-50 text-emerald-800 font-semibold' : 'text-slate-700 hover:bg-slate-50'
                  }`}>
                  <span className="truncate">{a}</span>
                  {sel && <Check className="w-4 h-4 text-emerald-600 flex-shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>

        <p className="text-[12px] text-slate-400">
          El cambio se guarda en la hoja del mes abierto. Sus turnos ya cargados se mantienen.
        </p>
      </div>
    </ModalBase>
  );
};

export default ModalTrasladoArea;
