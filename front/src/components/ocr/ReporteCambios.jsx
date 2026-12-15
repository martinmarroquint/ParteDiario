// src/components/ocr/ReporteCambios.jsx
// Reporte anual de cambios de turno por persona (jefes: su area; admin: todos).
// Junta las solicitudes aprobadas por el sistema y los cambios directos del
// administrador con oficio (o anteriores, sin oficio registrado).
import React, { useEffect, useMemo, useState } from 'react';
import { GitCompare, Search, X, RefreshCw, AlertCircle, ChevronDown, Info } from 'lucide-react';
import ModalBase, { claseInput } from '../ui/ModalBase';
import { apiClient } from './services/apiClient';
import { nombreMesLegible } from './constantes';

const TIPOS = {
  solicitud: { etiqueta: 'Solicitud', cls: 'bg-sky-50 text-sky-700' },
  oficio: { etiqueta: 'Oficio', cls: 'bg-violet-50 text-violet-700' },
  directo: { etiqueta: 'Directo', cls: 'bg-slate-100 text-slate-600' },
};

const useReporte = (anio, activo) => {
  const [estado, setEstado] = useState({ cargando: false, error: '', datos: null });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!activo || !anio) return undefined;
    let vivo = true;
    setEstado(e => ({ ...e, cargando: true, error: '' }));
    apiClient.getReporteCambios(anio)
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
        <p className="truncate text-[14px] sm:text-[13px] font-bold text-slate-800">{p.grado} {p.nombre}</p>
        <p className="truncate text-[12px] text-slate-500">{p.area || 'Sin área'}{p.dni ? ` · ${p.dni}` : ''}</p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {p.solicitudes > 0 && <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${TIPOS.solicitud.cls}`}>{p.solicitudes} por solicitud</span>}
          {p.oficios > 0 && <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${TIPOS.oficio.cls}`}>{p.oficios} por oficio</span>}
          {p.directos > 0 && <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${TIPOS.directo.cls}`}>{p.directos} directos</span>}
        </div>
      </div>
      <div className="flex-shrink-0 text-right">
        <p className="text-[18px] font-extrabold tabular-nums leading-tight text-slate-900">{p.total}<span className="ml-0.5 text-[11px] font-semibold text-slate-400">{p.total === 1 ? 'cambio' : 'cambios'}</span></p>
        <p className="text-[11px] text-slate-500 tabular-nums">{p.total_dias} {p.total_dias === 1 ? 'día' : 'días'} modificados</p>
      </div>
      <ChevronDown className={`mt-1 h-4 w-4 flex-shrink-0 text-slate-300 transition-transform ${abierta ? 'rotate-180' : ''}`} aria-hidden="true" />
    </button>
    {abierta && (
      <ul className="space-y-2 border-t border-slate-100 px-3.5 py-3">
        {p.detalle.map((d, i) => (
          <li key={i} className="text-[12px] text-slate-700">
            <p className="flex flex-wrap items-center gap-x-2">
              <span className={`rounded px-1.5 text-[11px] font-bold ${TIPOS[d.tipo]?.cls || ''}`}>{TIPOS[d.tipo]?.etiqueta || d.tipo}</span>
              <span className="font-semibold">{d.referencia}</span>
              <span className="text-slate-400">{String(d.fecha || '').slice(0, 10)}</span>
            </p>
            <p className="mt-0.5 text-slate-500">
              {d.hoja ? `${nombreMesLegible(d.hoja)} · ` : ''}día{d.dias.length === 1 ? '' : 's'} {d.dias.join(', ')}
              {d.cambios?.length ? ` · ${d.cambios.slice(0, 4).join(', ')}${d.cambios.length > 4 ? '…' : ''}` : ''}
            </p>
            {d.motivo && <p className="text-slate-500 italic">“{d.motivo}”</p>}
          </li>
        ))}
      </ul>
    )}
  </li>
);

export const ModalReporteCambios = ({ isOpen, onClose, anio, areaInicial = '' }) => {
  const [anioSel, setAnioSel] = useState(anio);
  const { cargando, error, datos, recargar } = useReporte(anioSel, isOpen);
  const [q, setQ] = useState('');
  const [area, setArea] = useState(areaInicial);
  const [tipo, setTipo] = useState('');
  const [abierta, setAbierta] = useState(null);

  const personas = useMemo(() => datos?.personas || [], [datos]);
  const areas = useMemo(() => [...new Set(personas.map(p => p.area).filter(a => a && a !== 'SIN_SERVICIO'))].sort(), [personas]);
  const lista = useMemo(() => {
    const t = q.trim().toLowerCase();
    return personas.filter(p => (!area || p.area === area)
      && (!tipo || (tipo === 'solicitud' ? p.solicitudes : tipo === 'oficio' ? p.oficios : p.directos) > 0)
      && (!t || `${p.nombre} ${p.grado} ${p.dni}`.toLowerCase().includes(t)));
  }, [personas, area, q, tipo]);
  const resumen = useMemo(() => {
    const base = personas.filter(p => !area || p.area === area);
    const sum = (k) => base.reduce((n, p) => n + p[k], 0);
    return { personas: base.length, solicitudes: sum('solicitudes'), oficios: sum('oficios'), directos: sum('directos') };
  }, [personas, area]);

  if (!isOpen) return null;
  const clave = (p) => p.dni || p.nombre;

  return (
    <ModalBase onClose={onClose} titulo={`Cambios de turno ${anioSel}`} subtitulo="Solicitudes aprobadas y cambios por oficio, por persona"
      icono={GitCompare} ancho="sm:max-w-3xl" pantallaCompleta z="z-[330]" cuerpoClassName="p-0" fondoCuerpo="bg-slate-50"
      accionesCabecera={(
        <button type="button" onClick={recargar} disabled={cargando} aria-label="Actualizar"
          className="w-10 h-10 grid place-items-center rounded-full hover:bg-white/15 disabled:opacity-50">
          <RefreshCw className={`h-5 w-5 ${cargando ? 'animate-spin' : ''}`} />
        </button>
      )}>
      <div className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur border-b border-slate-200 px-4 sm:px-5 py-3 space-y-2.5">
        <div className="grid grid-cols-4 gap-2">
          {[
            ['Personas', resumen.personas, '', 'text-slate-900'],
            ['Por solicitud', resumen.solicitudes, 'solicitud', 'text-sky-700'],
            ['Por oficio', resumen.oficios, 'oficio', 'text-violet-700'],
            ['Directos', resumen.directos, 'directo', 'text-slate-700'],
          ].map(([t, n, k, c]) => (
            <button key={t} type="button" onClick={() => k && setTipo(tipo === k ? '' : k)} aria-pressed={!!k && tipo === k}
              className={`rounded-xl border px-2.5 py-2 text-left ${k && tipo === k ? 'border-slate-900 ring-1 ring-slate-900 bg-white' : 'border-slate-200 bg-white'} ${k ? '' : 'cursor-default'}`}>
              <span className={`block text-[18px] font-extrabold tabular-nums leading-tight ${c}`}>{n}</span>
              <span className="block text-[11px] text-slate-500">{t}</span>
            </button>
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
        </div>
      </div>

      <div className="p-3 sm:p-5 space-y-2">
        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] font-semibold text-red-700">
            <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" /><span>{error}</span>
          </div>
        )}
        {cargando && !personas.length ? (
          [0, 1, 2, 3].map(i => <div key={i} className="h-[76px] rounded-2xl bg-white border border-slate-200 animate-pulse" />)
        ) : lista.length === 0 ? (
          <p className="py-12 text-center text-[14px] font-semibold text-slate-500">{personas.length ? 'Sin resultados' : 'No hay cambios de turno registrados en el año'}</p>
        ) : (
          <ul className="space-y-2">
            {lista.map(p => (
              <Fila key={clave(p)} p={p} abierta={abierta === clave(p)} onToggle={() => setAbierta(abierta === clave(p) ? null : clave(p))} />
            ))}
          </ul>
        )}
        <p className="flex items-start gap-1.5 pt-2 text-[12px] text-slate-400">
          <Info className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
          Un cambio es una solicitud aprobada o un oficio aplicado (aunque modifique varios días). Los “directos” son cambios anteriores hechos por el administrador sin oficio registrado.
        </p>
      </div>
    </ModalBase>
  );
};

export default ModalReporteCambios;
