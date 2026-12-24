// src/components/ocr/ReporteExoneraciones.jsx
// ============================================================
// REPORTE ANUAL DE EXONERACIONES DE ESFUERZO FISICO
// Por persona: cuantas exoneraciones y cuantos dias suma en el anio, y si
// tiene una vigente hoy. El backend ya filtra lo que cada cuenta puede ver.
// ============================================================

import React, { useMemo, useState } from 'react';
import { ShieldAlert, Search, ChevronDown, ChevronRight } from 'lucide-react';
import ModalBase, { claseBotonSecundario, COLOR_MODAL } from '../ui/ModalBase';
import { useExoneraciones, fechaCorta, fechaISO, COLOR_EXONERACION } from './services/exoneraciones';

const normDni = (s) => String(s || '').replace(/\D/g, '').replace(/^0+/, '');
const normNombre = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

/** Dias de la exoneracion que caen dentro del anio. */
const diasEnAnio = (e, anio) => {
  const ini = e.desde > fechaISO(anio, 1, 1) ? e.desde : fechaISO(anio, 1, 1);
  const fin = e.hasta < fechaISO(anio, 12, 31) ? e.hasta : fechaISO(anio, 12, 31);
  if (fin < ini) return 0;
  const [a1, m1, d1] = ini.split('-').map(Number); const [a2, m2, d2] = fin.split('-').map(Number);
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86400000) + 1;
};

const ReporteExoneraciones = ({ isOpen, onClose, anio, areaInicial = '' }) => {
  const { exoneraciones } = useExoneraciones(isOpen ? anio : null);
  const [area, setArea] = useState(areaInicial && areaInicial !== 'TODAS' ? areaInicial : 'TODAS');
  const [q, setQ] = useState('');
  const [abierta, setAbierta] = useState(null);

  const personas = useMemo(() => {
    const mapa = new Map();
    for (const e of exoneraciones) {
      const clave = normDni(e.dni) || normNombre(e.nombre);
      const p = mapa.get(clave) || { clave, nombre: e.nombre, grado: e.grado, area: e.area, ultimo: '', items: [], dias: 0, vigente: false };
      p.items.push(e);
      p.dias += diasEnAnio(e, anio);
      p.vigente = p.vigente || !!e.vigente;
      // Area y grado de la exoneracion mas reciente.
      if (e.desde >= p.ultimo) { p.ultimo = e.desde; p.area = e.area || p.area; p.grado = e.grado || p.grado; }
      mapa.set(clave, p);
    }
    return [...mapa.values()].sort((a, b) => b.dias - a.dias || a.nombre.localeCompare(b.nombre));
  }, [exoneraciones, anio]);

  const areas = useMemo(() => [...new Set([...personas.map(p => p.area), area !== 'TODAS' ? area : ''].filter(Boolean))].sort(), [personas, area]);
  const filtradas = personas.filter(p =>
    (area === 'TODAS' || p.area === area) &&
    (!q.trim() || normNombre(p.nombre).includes(normNombre(q))));
  const totalDias = filtradas.reduce((s, p) => s + p.dias, 0);
  const vigentes = filtradas.filter(p => p.vigente).length;

  if (!isOpen) return null;

  return (
    <ModalBase
      onClose={onClose}
      titulo={`Exoneraciones de esfuerzo físico ${anio}`}
      subtitulo="Por persona: cantidad, días acumulados y vigentes"
      icono={ShieldAlert}
      ancho="sm:max-w-3xl"
      z="z-[520]"
      pantallaCompleta
      pie={<button type="button" onClick={onClose} className={`${claseBotonSecundario} w-full sm:w-auto sm:ml-auto`}>Cerrar</button>}
    >
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-2">
          {[['Personas', filtradas.length], ['Días en el año', totalDias], ['Vigentes hoy', vigentes]].map(([t, v]) => (
            <div key={t} className="rounded-xl border border-slate-200 px-3 py-2">
              <p className="text-[11px] font-bold text-slate-500 uppercase">{t}</p>
              <p className="text-lg font-extrabold text-slate-800 tabular-nums">{v}</p>
            </div>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar personal…"
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/25 focus:border-emerald-500" />
          </div>
          {areas.length > 1 && (
            <select value={area} onChange={e => setArea(e.target.value)}
              className="h-10 px-3 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 sm:max-w-[45%]">
              <option value="TODAS">Todas las áreas</option>
              {areas.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          )}
        </div>

        {filtradas.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-400 rounded-xl border border-dashed border-slate-200">Sin exoneraciones registradas en {anio}.</p>
        ) : (
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-white text-xs" style={{ backgroundColor: COLOR_MODAL }}>
                  <th className="px-3 py-2 text-left">Personal</th>
                  <th className="px-2 py-2 text-center w-16">Veces</th>
                  <th className="px-2 py-2 text-center w-16">Días</th>
                </tr>
              </thead>
              <tbody>
                {filtradas.map(p => (
                  <React.Fragment key={p.clave}>
                    <tr className="border-t border-slate-100 cursor-pointer hover:bg-slate-50" onClick={() => setAbierta(abierta === p.clave ? null : p.clave)}>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {abierta === p.clave ? <ChevronDown className="w-4 h-4 text-slate-400 flex-shrink-0" /> : <ChevronRight className="w-4 h-4 text-slate-400 flex-shrink-0" />}
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-800 truncate">
                              {p.nombre}
                              {p.vigente && <span className="ml-2 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 align-middle">Vigente</span>}
                            </p>
                            <p className="text-xs text-slate-500 truncate">{[p.grado, p.area].filter(Boolean).join(' · ')}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-2 text-center font-bold tabular-nums">{p.items.length}</td>
                      <td className="px-2 py-2 text-center font-bold tabular-nums">{p.dias}</td>
                    </tr>
                    {abierta === p.clave && p.items.map(e => (
                      <tr key={e.id} className="bg-slate-50/70 text-xs">
                        <td colSpan={3} className="px-3 py-1.5 pl-10 text-slate-600">
                          <span className="inline-block w-2 h-2 rounded-full mr-2 align-middle" style={{ backgroundColor: COLOR_EXONERACION }} />
                          {fechaCorta(e.desde)} al {fechaCorta(e.hasta)} · {e.dias} días
                          {e.cie10 ? ` · CIE-10: ${e.cie10.split('|').map(t => t.split(' - ')[0].trim()).filter(Boolean).join(', ')}` : ''}
                          {e.medico ? ` · Dr(a). ${e.medico}` : ''}
                          {e.documento ? ` · ${e.documento}` : ''}{e.registrado_por ? ` · registró ${e.registrado_por}` : ''}
                        </td>
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </ModalBase>
  );
};

export default ReporteExoneraciones;
