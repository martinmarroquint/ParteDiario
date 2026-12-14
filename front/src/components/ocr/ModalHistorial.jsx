// src/components/ocr/ModalHistorial.jsx
// Historial de cambios cargado desde la hoja CAMBIOS (registro de Apps Script).
// Celular: tarjetas. PC: tabla. Con buscador.
import React, { useMemo, useState } from 'react';
import { History, Search, X, ArrowRight } from 'lucide-react';
import { TURNO_MAP } from './constantes';
import ModalBase, { claseInput } from '../ui/ModalBase';

const ModalHistorial = ({ isOpen, onClose, historialCambios = [] }) => {
  const [q, setQ] = useState('');
  const lista = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return historialCambios;
    return historialCambios.filter(c => [c.trabajador, c.responsable, c.area, c.turnoNuevo, c.turnoAnterior, c.fecha]
      .some(v => String(v || '').toLowerCase().includes(t)));
  }, [historialCambios, q]);

  if (!isOpen) return null;

  return (
    <ModalBase
      onClose={onClose}
      titulo="Historial de cambios"
      subtitulo={`${historialCambios.length} registro(s)`}
      icono={History}
      ancho="sm:max-w-5xl"
      pantallaCompleta
      z="z-[300]"
      cuerpoClassName="p-0"
      fondoCuerpo="bg-slate-50"
    >
      <div className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur px-4 sm:px-5 py-3 border-b border-slate-200">
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar persona, responsable, área o turno" className={`${claseInput} pl-10 pr-10`} />
          {q && <button onClick={() => setQ('')} aria-label="Limpiar busqueda" className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 grid place-items-center text-slate-400"><X className="w-4 h-4" /></button>}
        </div>
      </div>

      {lista.length === 0 ? (
        <div className="py-16 text-center px-6">
          <div className="w-16 h-16 rounded-3xl bg-white border border-slate-200 grid place-items-center mx-auto mb-3"><History className="w-8 h-8 text-slate-300" /></div>
          <p className="font-bold text-slate-700">{historialCambios.length ? 'Sin coincidencias' : 'No hay cambios registrados'}</p>
        </div>
      ) : (
        <div className="p-4 sm:p-5">
          {/* Celular: tarjetas */}
          <ul className="md:hidden space-y-2.5">
            {lista.map((c, i) => {
              const t = TURNO_MAP[c.turnoNuevoCodigo];
              return (
                <li key={i} className="bg-white rounded-2xl border border-slate-200 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[15px] font-bold text-slate-900 leading-tight">{c.trabajador || '—'}</p>
                    <span className="text-[12px] font-bold text-slate-500 bg-slate-100 rounded-lg px-2 py-0.5 flex-shrink-0">Día {c.dia}</span>
                  </div>
                  <div className="mt-2 flex items-center gap-2 flex-wrap">
                    <span className="text-[13px] text-slate-400 line-through">{c.turnoAnterior}</span>
                    <ArrowRight className="w-4 h-4 text-slate-400" />
                    <span className="text-[13px] font-extrabold px-2 py-0.5 rounded-lg" style={t ? { backgroundColor: t.color, color: t.texto } : { backgroundColor: '#f1f5f9', color: '#334155' }}>{c.turnoNuevo}</span>
                  </div>
                  <p className="mt-2 text-[12px] text-slate-500">
                    {c.fecha} {c.hora} · {c.responsable}{c.area ? ` · ${c.area}` : ''}
                  </p>
                  {c.tipo && <p className="text-[11px] font-bold uppercase text-slate-400 mt-0.5">{c.tipo}</p>}
                </li>
              );
            })}
          </ul>

          {/* PC: tabla */}
          <div className="hidden md:block bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-slate-50">
                <tr>
                  {['Fecha/Hora', 'Responsable', 'Trabajador', 'Día', 'Anterior', 'Nuevo', 'Tipo', 'Área'].map(h => (
                    <th key={h} className={`px-4 py-2.5 text-xs font-semibold text-slate-500 ${h === 'Día' ? 'text-center' : 'text-left'}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lista.map((c, i) => (
                  <tr key={i} className="hover:bg-slate-50">
                    <td className="px-4 py-2 text-xs text-slate-600 whitespace-nowrap">{c.fecha} {c.hora}</td>
                    <td className="px-4 py-2 text-xs text-slate-600">{c.responsable}</td>
                    <td className="px-4 py-2 text-xs font-medium">{c.trabajador}</td>
                    <td className="px-4 py-2 text-xs text-center">{c.dia}</td>
                    <td className="px-4 py-2 text-xs text-slate-400">{c.turnoAnterior}</td>
                    <td className="px-4 py-2 text-xs font-bold" style={{ color: TURNO_MAP[c.turnoNuevoCodigo]?.texto || '#334155' }}>{c.turnoNuevo}</td>
                    <td className="px-4 py-2 text-xs text-slate-500">{c.tipo}</td>
                    <td className="px-4 py-2 text-xs text-slate-500">{c.area}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </ModalBase>
  );
};

export default ModalHistorial;
