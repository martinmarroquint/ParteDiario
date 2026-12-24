// src/components/ocr/ModalAuditoria.jsx
// AUDITORIA DEL SISTEMA (solo administrador): quien hizo que, cuando y sobre
// que. La escribe el backend (hoja AUDITORIA) despues de cada operacion: desde
// el navegador no se puede saltar ni falsear. Los cambios de turnos celda por
// celda tambien quedan aqui (modulo "Rol de servicio").
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck, Search, X, RefreshCw, AlertTriangle, Download, History, ChevronDown, Info,
} from 'lucide-react';
import ModalBase, { claseInput } from '../ui/ModalBase';
import { apiClient } from './services/apiClient';

const ROL_TEXTO = {
  0: 'Usuario', 1: 'Jefe de Área', 2: 'Jefe de Departamento', 3: 'Jefe de División',
  4: 'Administrador', 5: 'Trámite', 6: 'Lectura', 7: 'Dirección', 8: 'Rancho',
};
// Rol principal para mostrar junto al nombre (mismo orden de prioridad que la sesion).
const rolPrincipal = (roles) => {
  const r = String(roles || '').split(',').map(Number).filter(n => !Number.isNaN(n));
  const p = [4, 7, 3, 2, 1, 5, 0, 6].find(x => r.includes(x));
  return p === undefined ? '' : ROL_TEXTO[p];
};

// Acciones que conviene notar de un vistazo.
const SENSIBLE = /desactiv|restableci|fallido|elimin|anul|reabri|baja|denegó|configuración|migraci/i;

const PERIODOS = [
  { k: 'hoy', label: 'Hoy', dias: 0 },
  { k: '7', label: '7 días', dias: 7 },
  { k: '30', label: '30 días', dias: 30 },
  { k: 'todo', label: 'Todo', dias: null },
];

const fechaDe = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? null : d; };
const diaTexto = (d) => d.toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const horaTexto = (d) => d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
const claveDia = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** CSV para Excel (separador ; y BOM para que respete las tildes). */
const descargarCsv = (registros) => {
  const col = ['fecha', 'nombre', 'usuario', 'roles', 'modulo', 'accion', 'objeto', 'detalle'];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const texto = [col.join(';'), ...registros.map(r => col.map(c => esc(r[c])).join(';'))].join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + texto], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `auditoria_${new Date().toISOString().slice(0, 10)}.csv` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const Registro = ({ r }) => {
  const [abierto, setAbierto] = useState(false);
  const d = fechaDe(r.fecha);
  const sensible = SENSIBLE.test(r.accion);
  const largo = String(r.detalle || '').length > 140;
  return (
    <li className="flex gap-3 px-4 py-3">
      <span className="w-12 flex-shrink-0 pt-0.5 text-[12px] font-bold tabular-nums text-slate-500">{d ? horaTexto(d) : '—'}</span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] leading-snug text-slate-800">
          <span className="font-bold text-slate-900">{r.nombre || r.usuario || 'Sistema'}</span>
          {rolPrincipal(r.roles) && <span className="text-slate-400"> · {rolPrincipal(r.roles)}</span>}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px]">
          {sensible && <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0 text-amber-600" aria-label="Acción sensible" />}
          <span className={`font-semibold ${sensible ? 'text-amber-800' : 'text-emerald-800'}`}>{r.accion}</span>
          {r.objeto && <span className="text-slate-600">— {r.objeto}</span>}
          <span className="rounded-md bg-slate-100 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-slate-500">{r.modulo}</span>
        </p>
        {r.detalle && (
          <p className={`mt-1 whitespace-pre-wrap break-words text-[12px] text-slate-500 ${largo && !abierto ? 'line-clamp-2' : ''}`}>{r.detalle}</p>
        )}
        {largo && (
          <button type="button" onClick={() => setAbierto(v => !v)} className="mt-0.5 text-[12px] font-bold text-emerald-700">
            {abierto ? 'Ver menos' : 'Ver detalle completo'}
          </button>
        )}
      </div>
    </li>
  );
};

const ModalAuditoria = ({ onClose, onVerCambiosRol = null }) => {
  const [registros, setRegistros] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [modulo, setModulo] = useState('');
  const [persona, setPersona] = useState('');
  const [periodo, setPeriodo] = useState('30');
  const [soloSensibles, setSoloSensibles] = useState(false);
  const [limite, setLimite] = useState(200);

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try {
      const r = await apiClient.getAuditoria();
      setRegistros(r?.registros || []);
    } catch (e) {
      setError(e.message || 'No se pudo cargar la auditoría.');
    } finally {
      setCargando(false);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { setLimite(200); }, [q, modulo, persona, periodo, soloSensibles]);

  const modulos = useMemo(() => [...new Set(registros.map(r => r.modulo).filter(Boolean))].sort(), [registros]);
  const personas = useMemo(() => [...new Set(registros.map(r => r.nombre).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')), [registros]);

  const filtrados = useMemo(() => {
    const t = q.trim().toLowerCase();
    const p = PERIODOS.find(x => x.k === periodo);
    let desde = null;
    if (p?.dias !== null && p?.dias !== undefined) {
      const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
      desde = hoy.getTime() - p.dias * 86400000;
    }
    return registros.filter(r => {
      if (modulo && r.modulo !== modulo) return false;
      if (persona && r.nombre !== persona) return false;
      if (soloSensibles && !SENSIBLE.test(r.accion)) return false;
      if (desde !== null) { const d = fechaDe(r.fecha); if (!d || d.getTime() < desde) return false; }
      return !t || [r.nombre, r.usuario, r.accion, r.objeto, r.detalle, r.modulo].some(v => String(v || '').toLowerCase().includes(t));
    });
  }, [registros, q, modulo, persona, periodo, soloSensibles]);

  // Agrupado por dia (ya vienen del mas reciente al mas antiguo).
  const grupos = useMemo(() => {
    const out = [];
    filtrados.slice(0, limite).forEach(r => {
      const d = fechaDe(r.fecha);
      const k = d ? claveDia(d) : 'sin-fecha';
      if (!out.length || out[out.length - 1].k !== k) out.push({ k, titulo: d ? diaTexto(d) : 'Sin fecha', items: [] });
      out[out.length - 1].items.push(r);
    });
    return out;
  }, [filtrados, limite]);

  const chip = (activo) => `flex-shrink-0 h-8 px-3 rounded-full text-[12px] font-bold transition ${activo ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'}`;

  return (
    <ModalBase
      onClose={onClose}
      titulo="Auditoría del sistema"
      subtitulo={cargando ? 'Cargando…' : `${filtrados.length} de ${registros.length} registro(s) · quién hizo qué y cuándo`}
      icono={ShieldCheck}
      ancho="sm:max-w-5xl"
      pantallaCompleta
      z="z-[300]"
      cuerpoClassName="p-0"
      fondoCuerpo="bg-slate-50"
      accionesCabecera={(
        <button type="button" onClick={cargar} disabled={cargando} aria-label="Actualizar"
          className="w-10 h-10 grid place-items-center rounded-full hover:bg-white/15 active:bg-white/25 disabled:opacity-50">
          <RefreshCw className={`h-5 w-5 ${cargando ? 'animate-spin' : ''}`} />
        </button>
      )}
    >
      <div className="sticky top-0 z-10 space-y-2.5 border-b border-slate-200 bg-slate-50/95 px-4 py-3 backdrop-blur sm:px-5">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar persona, acción, área, turno…"
              aria-label="Buscar en la auditoría" className={`${claseInput} pl-10 pr-10`} />
            {q && <button type="button" onClick={() => setQ('')} aria-label="Limpiar búsqueda" className="absolute right-1.5 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center text-slate-400"><X className="h-4 w-4" /></button>}
          </div>
          <div className="relative sm:w-64">
            <select value={persona} onChange={e => setPersona(e.target.value)} aria-label="Filtrar por persona" className={`${claseInput} appearance-none pr-9`}>
              <option value="">Todas las personas</option>
              {personas.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          </div>
        </div>
        <div className="flex gap-1.5 overflow-x-auto scrollbar-none" role="group" aria-label="Periodo">
          {PERIODOS.map(p => <button key={p.k} type="button" aria-pressed={periodo === p.k} onClick={() => setPeriodo(p.k)} className={chip(periodo === p.k)}>{p.label}</button>)}
          <span className="mx-1 w-px flex-shrink-0 bg-slate-200" />
          <button type="button" aria-pressed={soloSensibles} onClick={() => setSoloSensibles(v => !v)}
            className={`flex-shrink-0 h-8 px-3 rounded-full text-[12px] font-bold flex items-center gap-1 ${soloSensibles ? 'bg-amber-600 text-white' : 'bg-white border border-amber-200 text-amber-800'}`}>
            <AlertTriangle className="h-3.5 w-3.5" /> Solo sensibles
          </button>
        </div>
        <div className="flex gap-1.5 overflow-x-auto scrollbar-none" role="group" aria-label="Módulo">
          <button type="button" aria-pressed={!modulo} onClick={() => setModulo('')} className={chip(!modulo)}>Todos</button>
          {modulos.map(m => <button key={m} type="button" aria-pressed={modulo === m} onClick={() => setModulo(m)} className={chip(modulo === m)}>{m}</button>)}
        </div>
      </div>

      <div className="space-y-3 p-4 sm:p-5">
        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] font-semibold text-red-700">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" /><span className="flex-1">{error}</span>
            <button type="button" onClick={cargar} className="underline">Reintentar</button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => descargarCsv(filtrados)} disabled={!filtrados.length}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-[12px] font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 disabled:opacity-50">
            <Download className="h-4 w-4" /> Exportar lo filtrado (Excel)
          </button>
          {onVerCambiosRol && (
            <button type="button" onClick={onVerCambiosRol}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-[12px] font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5">
              <History className="h-4 w-4" /> Historial de cambios de turno (hoja CAMBIOS)
            </button>
          )}
        </div>

        {cargando && !registros.length ? (
          <div className="space-y-2" aria-busy="true">{[0, 1, 2, 3].map(i => <div key={i} className="h-16 animate-pulse rounded-2xl border border-slate-200 bg-white" />)}</div>
        ) : !filtrados.length ? (
          !error && (
            <div className="flex flex-col items-center py-14 text-center">
              <div className="mb-3 grid h-14 w-14 place-items-center rounded-2xl border border-slate-200 bg-white"><ShieldCheck className="h-7 w-7 text-slate-300" /></div>
              <p className="text-[14px] font-bold text-slate-700">{registros.length ? 'Nada coincide con los filtros' : 'Aún no hay registros'}</p>
              <p className="mt-1 text-[13px] text-slate-500">{registros.length ? 'Pruebe con otro periodo o quite filtros.' : 'Las acciones se registran desde que se activó la auditoría.'}</p>
            </div>
          )
        ) : (
          <>
            {grupos.map(g => (
              <section key={g.k} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <h4 className="border-b border-slate-100 bg-slate-50/60 px-4 py-2 text-[12px] font-bold capitalize text-slate-600">
                  {g.titulo} <span className="font-semibold normal-case text-slate-400">· {g.items.length}</span>
                </h4>
                <ul className="divide-y divide-slate-100">{g.items.map((r, i) => <Registro key={`${r.fecha}-${i}`} r={r} />)}</ul>
              </section>
            ))}
            {filtrados.length > limite && (
              <button type="button" onClick={() => setLimite(l => l + 200)}
                className="h-10 w-full rounded-xl border border-slate-200 bg-white text-[13px] font-bold text-slate-700 hover:bg-slate-50">
                Mostrar más ({filtrados.length - limite} restantes)
              </button>
            )}
          </>
        )}

        <p className="flex items-start gap-1.5 pt-1 text-[12px] text-slate-400">
          <Info className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
          Lo registra el servidor después de cada operación, con el usuario de la sesión: no se puede omitir ni falsear desde el navegador. Nunca guarda contraseñas ni diagnósticos médicos.
        </p>
      </div>
    </ModalBase>
  );
};

export default ModalAuditoria;
