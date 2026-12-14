// src/components/ocr/admin/PanelEncargados.jsx
// Encargados temporales de jefes (solo administrador).
// Mientras un jefe no esta, su encargado valida las solicitudes de cambio de
// turno que esperan en el paso de ese jefe (conducto regular).

import React, { useEffect, useMemo, useState } from 'react';
import { UserCheck, Plus, Loader2, CalendarRange, ArrowRight, Search, X, AlertTriangle, CheckCircle2 } from 'lucide-react';
import apiClient from '../services/apiClient';
import ModalBase, { claseInput, claseLabel, claseBotonPrimario, claseBotonSecundario, COLOR_MODAL, Aviso } from '../../ui/ModalBase';
import { iniciales } from '../constantes';

const ROLES_JEFE = ['jefe_area', 'jefe_departamento', 'jefe_division'];
const ETIQUETA_ROL = { jefe_area: 'Jefe de Área', jefe_departamento: 'Jefe de Departamento', jefe_division: 'Jefe de División' };

const hoyISO = () => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return p; // YYYY-MM-DD
};
const fechaCorta = (iso) => {
  if (!iso) return '';
  const [a, m, d] = String(iso).slice(0, 10).split('-');
  return d && m ? `${d}/${m}/${a}` : iso;
};

/** Buscador de una persona dentro de una lista de usuarios. */
const SelectorPersona = ({ id, etiqueta, opciones, valor, onElegir, ayuda }) => {
  const [q, setQ] = useState('');
  const elegido = opciones.find(o => o.id === valor);
  const lista = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (t ? opciones.filter(o => `${o.nombre} ${o.usuario} ${o.areasTexto}`.toLowerCase().includes(t)) : opciones).slice(0, 40);
  }, [opciones, q]);
  return (
    <div>
      <p id={`${id}-l`} className={claseLabel}>{etiqueta}</p>
      {elegido ? (
        <div className="flex items-center gap-3 p-2.5 rounded-xl border border-emerald-300 bg-emerald-50/50">
          <span className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 grid place-items-center text-[12px] font-extrabold flex-shrink-0">{iniciales(elegido.nombre)}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-bold text-slate-900 truncate">{elegido.nombre}</span>
            <span className="block text-[12px] text-slate-500 truncate">{elegido.detalle}</span>
          </span>
          <button type="button" onClick={() => onElegir(null)} aria-label="Cambiar" className="w-9 h-9 grid place-items-center rounded-lg text-slate-400 hover:bg-white"><X className="w-4 h-4" /></button>
        </div>
      ) : (
        <>
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input type="search" value={q} onChange={e => setQ(e.target.value)} aria-labelledby={`${id}-l`}
              placeholder="Buscar por nombre, DNI o área" className={`${claseInput} pl-10`} />
          </div>
          <ul className="mt-1.5 max-h-52 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white" role="listbox">
            {lista.map(o => (
              <li key={o.id}>
                <button type="button" onClick={() => onElegir(o.id)} className="w-full px-3 py-2 flex items-center gap-2.5 text-left hover:bg-slate-50">
                  <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-500 grid place-items-center text-[11px] font-bold flex-shrink-0">{iniciales(o.nombre)}</span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold text-slate-800 truncate">{o.nombre}</span>
                    <span className="block text-[11px] text-slate-500 truncate">{o.detalle}</span>
                  </span>
                </button>
              </li>
            ))}
            {!lista.length && <li className="px-3 py-4 text-center text-[13px] text-slate-400">Sin coincidencias</li>}
          </ul>
        </>
      )}
      {ayuda && <p className="text-[12px] text-slate-400 mt-1.5">{ayuda}</p>}
    </div>
  );
};

const ModalNuevoEncargado = ({ usuarios, onClose, onCreado }) => {
  const [titular, setTitular] = useState(null);
  const [suplente, setSuplente] = useState(null);
  const [desde, setDesde] = useState(hoyISO());
  const [hasta, setHasta] = useState('');
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const jefes = usuarios.filter(u => u.activo && ROLES_JEFE.includes(u.rol))
    .map(u => ({ ...u, detalle: `${ETIQUETA_ROL[u.rol]} · ${u.areasTexto || 'sin áreas'}` }));
  const candidatos = usuarios.filter(u => u.activo && u.id !== titular)
    .map(u => ({ ...u, detalle: `${u.usuario}${u.areasTexto ? ` · ${u.areasTexto}` : ''}` }));

  const guardar = async () => {
    setError('');
    if (!titular || !suplente) { setError('Elija al jefe y a su encargado.'); return; }
    if (hasta && hasta < desde) { setError('La fecha de fin no puede ser anterior al inicio.'); return; }
    setGuardando(true);
    try {
      await apiClient.crearSuplencia({ titular_id: Number(titular), suplente_id: Number(suplente), desde, hasta, motivo: motivo.trim() });
      onCreado();
    } catch (e) {
      setError(e.message || 'No se pudo asignar el encargado');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <ModalBase onClose={onClose} bloqueado={guardando} titulo="Asignar encargado temporal" subtitulo="Reemplaza a un jefe en la validación de solicitudes"
      icono={UserCheck} ancho="sm:max-w-xl" z="z-[560]"
      pie={(
        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={guardando} className={`${claseBotonSecundario} flex-1 sm:flex-none`}>Cancelar</button>
          <button type="button" onClick={guardar} disabled={guardando} className={`${claseBotonPrimario} flex-[2] sm:flex-none sm:ml-auto`} style={{ backgroundColor: COLOR_MODAL }}>
            {guardando ? <><Loader2 className="w-4 h-4 animate-spin" /> Guardando…</> : <><CheckCircle2 className="w-4 h-4" /> Asignar encargado</>}
          </button>
        </div>
      )}>
      <div className="space-y-4">
        <SelectorPersona id="enc-titular" etiqueta="1 · Jefe que estará ausente" opciones={jefes} valor={titular}
          onElegir={(v) => { setTitular(v); if (v === suplente) setSuplente(null); }} />
        <SelectorPersona id="enc-suplente" etiqueta="2 · Encargado (quien lo reemplaza)" opciones={candidatos} valor={suplente} onElegir={setSuplente}
          ayuda="Validará las solicitudes que esperan en el paso de ese jefe, con su mismo nivel." />
        <div>
          <p className={claseLabel}>3 · Periodo</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-[12px] text-slate-500">Desde</span>
              <input type="date" value={desde} onChange={e => setDesde(e.target.value)} className={claseInput} />
            </label>
            <label className="block">
              <span className="text-[12px] text-slate-500">Hasta (opcional)</span>
              <input type="date" value={hasta} min={desde} onChange={e => setHasta(e.target.value)} className={claseInput} />
            </label>
          </div>
          <p className="text-[12px] text-slate-400 mt-1.5">Sin fecha de fin, sigue vigente hasta que la finalice.</p>
        </div>
        <label className="block">
          <span className={claseLabel}>Motivo (opcional)</span>
          <input value={motivo} onChange={e => setMotivo(e.target.value)} maxLength={200} placeholder="Ej: vacaciones, comisión, descanso médico" className={claseInput} />
        </label>
        <p className="text-[12px] text-slate-500">Si el jefe ya tenía un encargado, se reemplaza por este.</p>
        {error && <Aviso>{error}</Aviso>}
      </div>
    </ModalBase>
  );
};

const PanelEncargados = ({ usuarios: usuariosRaw = [] }) => {
  const usuarios = useMemo(() => usuariosRaw.map(u => ({
    ...u, areasTexto: (Array.isArray(u.areas) ? u.areas : []).filter(Boolean).join(', '),
  })), [usuariosRaw]);
  const [lista, setLista] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [nuevo, setNuevo] = useState(false);
  const [finalizando, setFinalizando] = useState(null);

  const cargar = async () => {
    setCargando(true); setError('');
    try {
      const r = await apiClient.getSuplencias();
      setLista(r?.suplencias || []);
    } catch (e) {
      setError(e.message || 'No se pudieron cargar los encargados');
    } finally {
      setCargando(false);
    }
  };
  useEffect(() => { cargar(); }, []);

  const finalizar = async (s) => {
    if (!window.confirm(`¿Finalizar la encargatura de ${s.suplente_nombre} por ${s.titular_nombre}?\n\nDesde ahora las solicitudes vuelven a esperar al jefe titular.`)) return;
    setFinalizando(s.id);
    try { await apiClient.finalizarSuplencia(s.id); await cargar(); }
    catch (e) { setError(e.message || 'No se pudo finalizar'); }
    finally { setFinalizando(null); }
  };

  const hoy = hoyISO();
  const estadoDe = (s) => (s.estado !== 'ACTIVA' ? 'finalizada' : s.vigente ? 'vigente' : (s.desde > hoy ? 'programada' : 'vencida'));
  const vigentes = lista.filter(s => estadoDe(s) === 'vigente' || estadoDe(s) === 'programada');
  const pasadas = lista.filter(s => !vigentes.includes(s)).slice(0, 30);

  const Tarjeta = ({ s }) => {
    const est = estadoDe(s);
    const cls = { vigente: 'bg-emerald-100 text-emerald-800', programada: 'bg-sky-100 text-sky-800', vencida: 'bg-slate-100 text-slate-600', finalizada: 'bg-slate-100 text-slate-500' }[est];
    return (
      <li className="bg-white rounded-2xl border border-slate-200 p-3.5 flex flex-col md:flex-row md:items-center gap-3">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span className="min-w-0">
            <span className="block text-[11px] font-bold uppercase text-slate-400">Jefe</span>
            <span className="block text-[14px] font-bold text-slate-800 truncate">{s.titular_nombre}</span>
          </span>
          <ArrowRight className="w-4 h-4 text-slate-300 flex-shrink-0" />
          <span className="min-w-0">
            <span className="block text-[11px] font-bold uppercase text-slate-400">Encargado</span>
            <span className="block text-[14px] font-bold text-emerald-800 truncate">{s.suplente_nombre}</span>
          </span>
        </div>
        <div className="flex items-center gap-2 flex-wrap text-[12px] text-slate-500">
          <span className="flex items-center gap-1"><CalendarRange className="w-4 h-4" />{fechaCorta(s.desde)} – {s.hasta ? fechaCorta(s.hasta) : 'sin fin'}</span>
          {s.motivo && <span className="text-slate-400">· {s.motivo}</span>}
          <span className={`px-2 py-0.5 rounded-md font-bold capitalize ${cls}`}>{est}</span>
        </div>
        {(est === 'vigente' || est === 'programada') && (
          <button type="button" onClick={() => finalizar(s)} disabled={finalizando === s.id}
            className="h-10 px-3.5 rounded-xl border border-slate-200 text-[13px] font-bold text-red-600 hover:bg-red-50 flex items-center justify-center gap-1.5 disabled:opacity-50 flex-shrink-0">
            {finalizando === s.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <X className="w-4 h-4" />} Finalizar
          </button>
        )}
      </li>
    );
  };

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex-1">
          <h3 className="text-[16px] font-extrabold text-slate-900">Encargados temporales</h3>
          <p className="text-[13px] text-slate-500">Cuando un jefe no está, su encargado valida las solicitudes de cambio de turno en su lugar.</p>
        </div>
        <button type="button" onClick={() => setNuevo(true)} className={`${claseBotonPrimario} flex-shrink-0`} style={{ backgroundColor: COLOR_MODAL }}>
          <Plus className="w-4 h-4" /> Asignar encargado
        </button>
      </div>

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm font-semibold text-red-700 flex items-center gap-2"><AlertTriangle className="w-4 h-4" />{error}</div>}

      {cargando ? (
        <div className="space-y-2">{[0, 1].map(i => <div key={i} className="h-20 rounded-2xl bg-white border border-slate-200 animate-pulse" />)}</div>
      ) : (
        <>
          <section>
            <p className="text-[12px] font-bold uppercase tracking-wide text-slate-500 mb-2">Vigentes y programadas ({vigentes.length})</p>
            {vigentes.length ? <ul className="space-y-2">{vigentes.map(s => <Tarjeta key={s.id} s={s} />)}</ul>
              : <p className="text-[13px] text-slate-400 bg-white rounded-2xl border border-dashed border-slate-300 p-5 text-center">Ningún jefe tiene encargado en este momento.</p>}
          </section>
          {pasadas.length > 0 && (
            <section>
              <p className="text-[12px] font-bold uppercase tracking-wide text-slate-500 mb-2">Historial</p>
              <ul className="space-y-2 opacity-80">{pasadas.map(s => <Tarjeta key={s.id} s={s} />)}</ul>
            </section>
          )}
        </>
      )}

      {nuevo && <ModalNuevoEncargado usuarios={usuarios} onClose={() => setNuevo(false)} onCreado={() => { setNuevo(false); cargar(); }} />}
    </div>
  );
};

export default PanelEncargados;
