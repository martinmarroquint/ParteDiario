// src/components/ocr/ReporteDescansos.jsx
// Reporte anual de descansos medicos (jefes: su area; administrador: todos).
// Lo calcula el backend desde las celdas DESCANSO MEDICO de los meses del
// anio (/descansos/reporte-anual). "Revisar" marca RECURRENCIA (3 o mas
// episodios en el anio); no es una conclusion, es para conversarlo.
import React, { useEffect, useMemo, useState } from 'react';
import { Stethoscope, Search, X, RefreshCw, AlertCircle, ChevronDown, Info } from 'lucide-react';
import ModalBase, { claseInput } from '../ui/ModalBase';
import { apiClient } from './services/apiClient';
import { MESES } from './constantes';

const MES_CORTO = MESES.map(m => m.slice(0, 3).toLowerCase());
const DIA_CORTO = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];

const fechaCorta = (iso) => {
  const [, m, d] = iso.split('-').map(Number);
  return `${d} ${MES_CORTO[m - 1]}`;
};

const useReporte = (anio, activo) => {
  const [estado, setEstado] = useState({ cargando: false, error: '', datos: null });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!activo || !anio) return undefined;
    let vivo = true;
    setEstado(e => ({ ...e, cargando: true, error: '' }));
    apiClient.getReporteDescansos(anio)
      .then(datos => { if (vivo) setEstado({ cargando: false, error: '', datos }); })
      .catch(e => { if (vivo) setEstado(prev => ({ cargando: false, error: e.message || 'No se pudo cargar el reporte.', datos: prev.datos })); });
    return () => { vivo = false; };
  }, [anio, activo, version]);
  return { ...estado, recargar: () => setVersion(v => v + 1) };
};

const Fila = ({ p, abierta, onToggle }) => (
  <li className="rounded-2xl border border-slate-200 bg-white">
    <button type="button" onClick={onToggle} aria-expanded={abierta} className="flex w-full items-start gap-3 px-3.5 py-3 text-left">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-[14px] sm:text-[13px] font-bold text-slate-800">
          <span className="truncate">{p.grado} {p.nombre}</span>
          {p.revisar && <span className="flex-shrink-0 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800">Revisar</span>}
        </p>
        <p className="text-[12px] text-slate-500 truncate">{p.area || 'Sin área'}{p.dni ? ` · ${p.dni}` : ''}</p>
        {p.motivos?.length > 0 && <p className="mt-0.5 text-[12px] text-amber-800">{p.motivos.join(' · ')}</p>}
      </div>
      <div className="flex-shrink-0 text-right">
        <p className="text-[18px] font-extrabold tabular-nums leading-tight text-slate-900">{p.dias}<span className="ml-0.5 text-[11px] font-semibold text-slate-400">días</span></p>
        <p className="text-[11px] text-slate-500 tabular-nums">{p.episodios} {p.episodios === 1 ? 'vez' : 'veces'} · prom. {p.promedio} d</p>
      </div>
      <ChevronDown className={`mt-1 h-4 w-4 flex-shrink-0 text-slate-300 transition-transform ${abierta ? 'rotate-180' : ''}`} aria-hidden="true" />
    </button>
    {abierta && (
      <div className="border-t border-slate-100 px-3.5 py-3">
        <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-400">Episodios</p>
        <ul className="space-y-1">
          {p.detalle.map((e) => (
            <li key={e.inicio} className="flex flex-wrap items-center gap-x-2 text-[12px] text-slate-700">
              <span className="font-semibold tabular-nums">
                {e.inicio === e.fin ? `${DIA_CORTO[e.dia_semana_inicio]} ${fechaCorta(e.inicio)}` : `${fechaCorta(e.inicio)} – ${fechaCorta(e.fin)}`}
              </span>
              <span className="text-slate-500 tabular-nums">{e.dias} {e.dias === 1 ? 'día' : 'días'}</span>
              {e.corto && <span className="rounded bg-slate-100 px-1.5 text-[11px] text-slate-600">corto</span>}
              {e.junto_a_descanso && <span className="rounded bg-slate-100 px-1.5 text-[11px] text-slate-600">junto a franco/feriado</span>}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[11px] text-slate-400">
          Junto a franco o feriado: {p.junto_a_descanso} de {p.episodios} (por azar se esperaría ~{Math.round((p.junto_esperado || 0) * 100)}% según su rol).
        </p>
      </div>
    )}
  </li>
);

export const ModalReporteDescansos = ({ isOpen, onClose, anio, areaInicial = '' }) => {
  const [anioSel, setAnioSel] = useState(anio);
  const { cargando, error, datos, recargar } = useReporte(anioSel, isOpen);
  const [q, setQ] = useState('');
  const [area, setArea] = useState(areaInicial);
  const [soloRevisar, setSoloRevisar] = useState(false);
  const [abierta, setAbierta] = useState(null);

  const personas = useMemo(() => datos?.personas || [], [datos]);
  const areas = useMemo(() => [...new Set(personas.map(p => p.area).filter(a => a && a !== 'SIN_SERVICIO'))].sort(), [personas]);
  const lista = useMemo(() => {
    const t = q.trim().toLowerCase();
    return personas.filter(p => (!area || p.area === area) && (!soloRevisar || p.revisar)
      && (!t || `${p.nombre} ${p.grado} ${p.dni}`.toLowerCase().includes(t)));
  }, [personas, area, q, soloRevisar]);
  const resumen = useMemo(() => {
    const base = personas.filter(p => !area || p.area === area);
    return {
      personas: base.length,
      dias: base.reduce((n, p) => n + p.dias, 0),
      episodios: base.reduce((n, p) => n + p.episodios, 0),
      revisar: base.filter(p => p.revisar).length,
    };
  }, [personas, area]);

  if (!isOpen) return null;
  const leidos = datos?.meses_leidos || [];

  return (
    <ModalBase onClose={onClose} titulo={`Descansos médicos ${anioSel}`}
      subtitulo={leidos.length && leidos.length < 12 ? `Meses con rol: ${leidos.map(m => MES_CORTO[m - 1]).join(', ')}` : 'Resumen anual por persona'}
      icono={Stethoscope} ancho="sm:max-w-3xl" pantallaCompleta z="z-[330]" cuerpoClassName="p-0" fondoCuerpo="bg-slate-50"
      accionesCabecera={(
        <button type="button" onClick={recargar} disabled={cargando} aria-label="Actualizar"
          className="w-10 h-10 grid place-items-center rounded-full hover:bg-white/15 disabled:opacity-50">
          <RefreshCw className={`h-5 w-5 ${cargando ? 'animate-spin' : ''}`} />
        </button>
      )}>
      <div className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur border-b border-slate-200 px-4 sm:px-5 py-3 space-y-2.5">
        <div className="grid grid-cols-4 gap-2">
          {[
            ['Personas', resumen.personas, 'text-slate-900'],
            ['Días', resumen.dias, 'text-slate-900'],
            ['Episodios', resumen.episodios, 'text-slate-900'],
            ['A revisar', resumen.revisar, 'text-amber-700'],
          ].map(([t, n, c]) => (
            <div key={t} className="rounded-xl border border-slate-200 bg-white px-2.5 py-2">
              <span className={`block text-[18px] font-extrabold tabular-nums leading-tight ${c}`}>{n}</span>
              <span className="block text-[11px] text-slate-500">{t}</span>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar por nombre o DNI" className={`${claseInput} pl-10 pr-9`} />
            {q && <button onClick={() => setQ('')} aria-label="Limpiar" className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 grid place-items-center text-slate-400"><X className="w-4 h-4" /></button>}
          </div>
          {areas.length > 1 && (
            <select value={area} onChange={e => setArea(e.target.value)} aria-label="Filtrar por área" className={`${claseInput} !w-auto max-w-[220px] truncate`}>
              <option value="">Todas las áreas</option>
              {areas.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          )}
          <select value={anioSel} onChange={e => setAnioSel(Number(e.target.value))} aria-label="Año" className={`${claseInput} !w-auto`}>
            {[anio - 1, anio, anio + 1].map(a => <option key={a} value={a}>{a}</option>)}
          </select>
          <button type="button" onClick={() => setSoloRevisar(v => !v)} aria-pressed={soloRevisar}
            className={`h-12 sm:h-11 px-3.5 rounded-xl border text-[13px] font-bold transition ${soloRevisar ? 'border-amber-300 bg-amber-50 text-amber-800' : 'border-slate-200 bg-white text-slate-600'}`}>
            Solo a revisar
          </button>
        </div>
      </div>

      <div className="p-3 sm:p-5 space-y-2">
        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] font-semibold text-red-700">
            <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" /><span>{error}</span>
          </div>
        )}
        {cargando && !personas.length ? (
          [0, 1, 2, 3].map(i => <div key={i} className="h-[72px] rounded-2xl bg-white border border-slate-200 animate-pulse" />)
        ) : lista.length === 0 ? (
          <p className="py-12 text-center text-[14px] font-semibold text-slate-500">{personas.length ? 'Sin resultados' : 'No hay descansos médicos en el año'}</p>
        ) : (
          <ul className="space-y-2">
            {lista.map(p => (
              <Fila key={p.dni || p.nombre} p={p} abierta={abierta === (p.dni || p.nombre)}
                onToggle={() => setAbierta(abierta === (p.dni || p.nombre) ? null : (p.dni || p.nombre))} />
            ))}
          </ul>
        )}
        <p className="flex items-start gap-1.5 pt-2 text-[12px] text-slate-400">
          <Info className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
          “Revisar” marca a quien tuvo 3 o más episodios en el año (recurrencia). Es una alerta para conversar, no una conclusión: cada descanso tiene su sustento médico.
        </p>
      </div>
    </ModalBase>
  );
};

export default ModalReporteDescansos;
