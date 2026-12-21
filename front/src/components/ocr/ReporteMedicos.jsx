// src/components/ocr/ReporteMedicos.jsx
// ============================================================
// RANKING ANUAL DE MEDICOS
// Medicos ordenados de mas a menos por los descansos medicos y las
// exoneraciones de esfuerzo fisico que otorgaron en el anio. Cada cuenta ve
// los registros de lo que puede ver (el backend filtra por permisos).
// Cada registro cuenta en el anio en que empieza.
// ============================================================

import React, { useEffect, useMemo, useState } from 'react';
import { Stethoscope, Loader2, AlertTriangle, Search } from 'lucide-react';
import ModalBase, { claseBotonSecundario, COLOR_MODAL } from '../ui/ModalBase';
import { apiClient } from './services/apiClient';

// Dos series validadas (CVD ΔE 36.8): morado = descanso medico, ambar = exoneracion.
const SERIES = [
  { k: 'descansos', dias: 'dias_descanso', label: 'Descansos médicos', color: '#A855F7' },
  { k: 'exoneraciones', dias: 'dias_exoneracion', label: 'Exoneraciones', color: '#F59E0B' },
];
const ORDENES = [
  { k: 'total', label: 'Total' },
  { k: 'descansos', label: 'Descansos' },
  { k: 'exoneraciones', label: 'Exoneraciones' },
];

const ReporteMedicos = ({ isOpen, onClose, anio }) => {
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState(null);
  const [orden, setOrden] = useState('total');
  const [q, setQ] = useState('');

  useEffect(() => {
    if (!isOpen || !anio) return undefined;
    let vivo = true;
    setCargando(true); setError(null);
    apiClient.getRankingMedicos(anio)
      .then(r => { if (vivo) setDatos(r); })
      .catch(e => { if (vivo) setError(e?.message || 'No se pudo cargar la estadística'); })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [isOpen, anio]);

  const medicos = useMemo(() => {
    const lista = [...(datos?.medicos || [])];
    lista.sort((a, b) => (b[orden] - a[orden]) || (b.total - a.total) || a.medico.localeCompare(b.medico));
    const t = q.trim().toUpperCase();
    return t ? lista.filter(m => m.medico.toUpperCase().includes(t)) : lista;
  }, [datos, orden, q]);

  const max = Math.max(1, ...(datos?.medicos || []).map(m => m.total));

  if (!isOpen) return null;

  return (
    <ModalBase
      onClose={onClose}
      titulo={`Médicos ${anio}`}
      subtitulo="Descansos médicos y exoneraciones otorgados, de más a menos"
      icono={Stethoscope}
      ancho="sm:max-w-3xl"
      z="z-[520]"
      pantallaCompleta
      pie={<button type="button" onClick={onClose} className={`${claseBotonSecundario} w-full sm:w-auto sm:ml-auto`}>Cerrar</button>}
    >
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-2">
          {[
            ['Médicos', datos?.medicos?.length ?? '—'],
            ['Descansos', datos?.total_descansos ?? '—'],
            ['Exoneraciones', datos?.total_exoneraciones ?? '—'],
          ].map(([t, v]) => (
            <div key={t} className="rounded-xl border border-slate-200 px-3 py-2">
              <p className="text-[11px] font-bold text-slate-500 uppercase">{t}</p>
              <p className="text-lg font-extrabold text-slate-800 tabular-nums">{v}</p>
            </div>
          ))}
        </div>

        {/* Filtros en una fila: orden + busqueda */}
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 p-0.5 bg-slate-50" role="group" aria-label="Ordenar por">
            {ORDENES.map(o => (
              <button key={o.k} type="button" onClick={() => setOrden(o.k)} aria-pressed={orden === o.k}
                className={`h-9 px-3 rounded-lg text-xs font-bold transition ${orden === o.k ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                {o.label}
              </button>
            ))}
          </div>
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar médico…"
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/25 focus:border-emerald-500" />
          </div>
        </div>

        {/* Leyenda (2 series) */}
        <div className="flex flex-wrap gap-4 text-xs text-slate-600">
          {SERIES.map(s => (
            <span key={s.k} className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm" style={{ backgroundColor: s.color }} aria-hidden="true" />{s.label}
            </span>
          ))}
        </div>

        {error ? (
          <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2 text-sm font-semibold text-red-700" role="alert">
            <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" /><span>{error}</span>
          </div>
        ) : cargando && !datos ? (
          <div className="py-16 grid place-items-center"><Loader2 className="w-8 h-8 animate-spin text-emerald-600" /></div>
        ) : medicos.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-400 rounded-xl border border-dashed border-slate-200">Sin registros en {anio}.</p>
        ) : (
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-white text-xs" style={{ backgroundColor: COLOR_MODAL }}>
                  <th className="px-2 py-2 text-center w-8">#</th>
                  <th className="px-2 py-2 text-left">Médico</th>
                  <th className="px-2 py-2 text-center w-20">Descansos</th>
                  <th className="px-2 py-2 text-center w-20">Exoner.</th>
                  <th className="px-2 py-2 text-center w-12">Total</th>
                </tr>
              </thead>
              <tbody className={cargando ? 'opacity-60' : ''}>
                {medicos.map((m, i) => (
                  <tr key={m.medico} className="border-t border-slate-100 hover:bg-slate-50/70">
                    <td className="px-2 py-2 text-center text-slate-400 font-mono text-xs">{i + 1}</td>
                    <td className="px-2 py-2">
                      <p className="font-semibold text-slate-800 truncate">{m.medico}</p>
                      {m.especialidad && <p className="text-[11px] text-slate-500 truncate">{m.especialidad}</p>}
                      {/* Barra apilada: largo = total del medico frente al maximo */}
                      <div className="mt-1.5 flex gap-[2px] h-2" style={{ width: `${(m.total / max) * 100}%` }}
                        role="img" aria-label={`${m.descansos} descansos y ${m.exoneraciones} exoneraciones`}>
                        {SERIES.map(s => m[s.k] > 0 && (
                          <span key={s.k} className="h-full rounded-[4px] first:rounded-l-[4px]"
                            style={{ flexGrow: m[s.k], backgroundColor: s.color }}
                            title={`${s.label}: ${m[s.k]} (${m[s.dias]} días)`} />
                        ))}
                      </div>
                    </td>
                    <td className="px-2 py-2 text-center tabular-nums">
                      <span className="font-bold text-slate-800">{m.descansos}</span>
                      <span className="block text-[11px] text-slate-500">{m.dias_descanso} días</span>
                    </td>
                    <td className="px-2 py-2 text-center tabular-nums">
                      <span className="font-bold text-slate-800">{m.exoneraciones}</span>
                      <span className="block text-[11px] text-slate-500">{m.dias_exoneracion} días</span>
                    </td>
                    <td className="px-2 py-2 text-center font-extrabold text-slate-800 tabular-nums">{m.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-[11px] text-slate-400">
          Cuenta los descansos registrados desde el sistema y las exoneraciones; cada uno en el año en que empieza.
        </p>
      </div>
    </ModalBase>
  );
};

export default ReporteMedicos;
