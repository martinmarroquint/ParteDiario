// src/components/ocr/movil/MovilUI.jsx
// Piezas visuales de la vista movil. Sin estado de datos: solo presentacion.
// Todas usan el calendario lunes-primero de ./calendario.

import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft, ChevronRight, ChevronDown, X, Search, Check, FileText, CalendarDays, Clock, ShieldCheck, Umbrella,
} from 'lucide-react';
import { TURNO_MAP, TURNOS, MESES, COLOR_PRIMARIO, iniciales } from '../constantes';
import { SEMANA, celdasMes, fechaLarga, MESES_CORTOS } from './calendario';
import { ETIQUETA_GUARDIA } from '../guardia';

// Vibracion corta al tocar (Android). En iOS no existe y no pasa nada.
export const vibrar = () => { try { navigator.vibrate?.(8); } catch { /* noop */ } };

const tamCodigo = (codigo) => (codigo.length >= 4 ? 'text-[9px]' : codigo.length === 3 ? 'text-[10px]' : 'text-[13px]');

// ============================================
// HOJA INFERIOR (bottom sheet)
// ============================================
export const HojaInferior = ({ abierto, onClose, titulo, subtitulo, children, z = 'z-[260]' }) => {
  useEffect(() => {
    if (!abierto) return undefined;
    const onEsc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onEsc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onEsc); document.body.style.overflow = prev; };
  }, [abierto, onClose]);
  if (!abierto) return null;
  return (
    <div className={`fixed inset-0 ${z} flex items-end justify-center bg-slate-900/50 backdrop-blur-[2px] animate-lista-in`} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={titulo}
        className="w-full max-w-md max-h-[88vh] flex flex-col bg-white rounded-t-3xl shadow-2xl safe-area-bottom animate-sheet-up"
        onClick={(e) => e.stopPropagation()}>
        <div className="pt-2 pb-1 flex justify-center"><span className="w-10 h-1.5 rounded-full bg-slate-200" /></div>
        {titulo && (
          <div className="px-5 pb-3 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900">{titulo}</h3>
              {subtitulo && <p className="text-xs text-slate-500 mt-0.5">{subtitulo}</p>}
            </div>
            <button onClick={onClose} className="p-2 -mr-2 rounded-full text-slate-400 active:bg-slate-100" aria-label="Cerrar"><X className="w-5 h-5" /></button>
          </div>
        )}
        <div className="overflow-y-auto overscroll-contain">{children}</div>
      </div>
    </div>
  );
};

// ============================================
// NAVEGADOR DE MES (en la cabecera de color)
// ============================================
export const NavegadorMes = ({ mes, anio, onPrev, onNext, puedePrev, puedeNext, onAbrirSelector, mostrarHoy, onHoy }) => (
  <div className="flex items-center gap-1.5">
    <button onClick={onPrev} disabled={!puedePrev} aria-label="Mes anterior"
      className="w-10 h-10 grid place-items-center rounded-full bg-white/10 active:bg-white/25 disabled:opacity-30 transition">
      <ChevronLeft className="w-5 h-5" />
    </button>
    <button onClick={onAbrirSelector} aria-label="Elegir mes"
      className="flex-1 h-10 px-3 rounded-full bg-white/15 active:bg-white/25 flex items-center justify-center gap-1.5 font-bold text-[15px] tracking-tight transition">
      <CalendarDays className="w-4 h-4 opacity-80" />
      <span className="capitalize">{MESES[mes - 1]}</span>
      <span className="font-semibold opacity-80">{anio}</span>
      <ChevronDown className="w-4 h-4 opacity-70" />
    </button>
    <button onClick={onNext} disabled={!puedeNext} aria-label="Mes siguiente"
      className="w-10 h-10 grid place-items-center rounded-full bg-white/10 active:bg-white/25 disabled:opacity-30 transition">
      <ChevronRight className="w-5 h-5" />
    </button>
    {mostrarHoy && (
      <button onClick={onHoy} className="h-10 px-3.5 rounded-full bg-white text-[13px] font-bold shadow-sm active:scale-95 transition" style={{ color: COLOR_PRIMARIO }}>
        Hoy
      </button>
    )}
  </div>
);

// ============================================
// SELECTOR DE MES (hoja inferior con anios y meses que existen)
// ============================================
export const SelectorMes = ({ abierto, onClose, mes, anio, anios, mesesDisponibles, onElegir }) => {
  const [anioVista, setAnioVista] = useState(anio);
  useEffect(() => { if (abierto) setAnioVista(anio); }, [abierto, anio]);
  const disponibles = mesesDisponibles(anioVista);
  const hoy = new Date();
  return (
    <HojaInferior abierto={abierto} onClose={onClose} titulo="Elegir mes" subtitulo="Solo se muestran los meses que tienen rol creado">
      <div className="px-5 pb-6">
        <div className="flex gap-2 overflow-x-auto scrollbar-hide pb-3">
          {anios.map(a => (
            <button key={a} onClick={() => setAnioVista(a)}
              className={`px-4 h-9 rounded-full text-sm font-bold flex-shrink-0 transition ${a === anioVista ? 'text-white shadow' : 'bg-slate-100 text-slate-600'}`}
              style={a === anioVista ? { backgroundColor: COLOR_PRIMARIO } : undefined}>
              {a}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {MESES.map((nombre, i) => {
            const m = i + 1;
            const existe = disponibles.includes(m);
            const activo = m === mes && anioVista === anio;
            const esActual = m === hoy.getMonth() + 1 && anioVista === hoy.getFullYear();
            return (
              <button key={m} disabled={!existe} onClick={() => { onElegir(m, anioVista); onClose(); }}
                className={`relative h-14 rounded-2xl text-sm font-semibold border transition active:scale-95 disabled:active:scale-100
                  ${activo ? 'text-white border-transparent shadow-md' : existe ? 'bg-white border-slate-200 text-slate-800' : 'bg-slate-50 border-slate-100 text-slate-300'}`}
                style={activo ? { backgroundColor: COLOR_PRIMARIO } : undefined}>
                {nombre}
                {esActual && <span className={`absolute top-2 right-2 w-1.5 h-1.5 rounded-full ${activo ? 'bg-white' : 'bg-emerald-500'}`} />}
              </button>
            );
          })}
        </div>
      </div>
    </HojaInferior>
  );
};

// ============================================
// CABECERA DE SEMANA (fija arriba de la lista)
// Los 7 dias con su numero REAL; las tarjetas se alinean con estas columnas.
// ============================================
export const CabeceraSemana = ({ slots, semana, totalSemanas, rango, onPrev, onNext, onIr, puedePrev, puedeNext }) => (
  <div className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200 shadow-[0_1px_8px_rgba(15,23,42,0.04)]">
    <div className="px-3 pt-2 flex items-center justify-between">
      <button onClick={onPrev} disabled={!puedePrev} aria-label="Semana anterior"
        className="w-9 h-9 grid place-items-center rounded-full text-slate-500 active:bg-slate-100 disabled:opacity-25 transition">
        <ChevronLeft className="w-5 h-5" />
      </button>
      <div className="flex flex-col items-center">
        <span className="text-[13px] font-bold text-slate-800">{rango}</span>
        <div className="flex gap-1 mt-1" role="tablist" aria-label="Semanas del mes">
          {Array.from({ length: totalSemanas }).map((_, i) => (
            <button key={i} role="tab" aria-selected={i === semana} aria-label={`Semana ${i + 1}`} onClick={() => onIr(i)}
              className={`h-1.5 rounded-full transition-all ${i === semana ? 'w-5' : 'w-1.5 bg-slate-200'}`}
              style={i === semana ? { backgroundColor: COLOR_PRIMARIO } : undefined} />
          ))}
        </div>
      </div>
      <button onClick={onNext} disabled={!puedeNext} aria-label="Semana siguiente"
        className="w-9 h-9 grid place-items-center rounded-full text-slate-500 active:bg-slate-100 disabled:opacity-25 transition">
        <ChevronRight className="w-5 h-5" />
      </button>
    </div>
    <div className="px-3 pb-2 pt-1.5">
      <div className="px-[11px] grid grid-cols-7 gap-1.5">
        {slots.map((s, i) => (
          <div key={s.fecha} className={`relative flex flex-col items-center pt-1 pb-1.5 ${s.fuera ? 'opacity-35' : ''}`}
            aria-current={s.esHoy ? 'date' : undefined}>
            <span className={`text-[10px] font-semibold uppercase leading-none ${s.esHoy ? 'text-emerald-600' : s.esFinDeSemana ? 'text-rose-400' : 'text-slate-400'}`}>
              {SEMANA[i].corto}
            </span>
            <span className={`text-[15px] leading-tight mt-0.5 ${s.esHoy ? 'font-extrabold text-emerald-600' : s.esFinDeSemana ? 'font-bold text-rose-500' : 'font-bold text-slate-800'}`}>
              {s.dia}
            </span>
            {s.esHoy && <span className="absolute bottom-0 w-1 h-1 rounded-full bg-emerald-500" />}
          </div>
        ))}
      </div>
    </div>
  </div>
);

// ============================================
// TARJETA DE UN TRABAJADOR (memorizada)
// Solo se vuelve a dibujar si cambian SUS turnos, la semana o su seleccion.
// ============================================
export const FilaEmpleado = React.memo(function FilaEmpleado({
  emp, turnosEmp, slots, celdasModificadas, seleccionado, francosInvalidos,
  rolHabilitado, esAdmin, onToggle, onDia, onKey, onCambio,
}) {
  let horasSemana = 0;
  slots.forEach(s => { if (!s.fuera) { const t = TURNO_MAP[turnosEmp?.[s.dia] || '']; if (t?.horas) horasSemana += t.horas; } });
  return (
    <div data-empleado-id={emp.id}
      className={`bg-white rounded-2xl border transition-shadow ${seleccionado ? 'border-emerald-400 ring-2 ring-emerald-100 shadow-md' : francosInvalidos ? 'border-rose-300 ring-1 ring-rose-100' : 'border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]'}`}>
      <div className="pl-2 pr-2 pt-2 pb-1.5 flex items-center gap-2">
        <button
          onClick={() => rolHabilitado && onToggle(emp.id)}
          disabled={!rolHabilitado}
          aria-label={seleccionado ? 'Quitar de la seleccion' : 'Seleccionar'}
          aria-pressed={seleccionado}
          className={`w-9 h-9 rounded-full flex-shrink-0 grid place-items-center text-[12px] font-bold transition active:scale-90 ${seleccionado ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-500'}`}>
          {seleccionado ? <Check className="w-4 h-4" strokeWidth={3} /> : iniciales(emp.nombre)}
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-bold text-slate-900 truncate leading-tight">{emp.nombre}</p>
          <p className="text-[11px] text-slate-500 truncate leading-tight mt-0.5">
            {emp.grado}{esAdmin && emp.area ? <> · <span className="text-slate-400">{emp.area}</span></> : null}
          </p>
        </div>
        {francosInvalidos && <span className="text-[10px] font-bold text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded-md flex-shrink-0">3+ F</span>}
        <span className="text-[11px] font-bold px-2 py-1 rounded-lg bg-slate-50 text-slate-600 flex-shrink-0 tabular-nums" title="Horas de la semana">{horasSemana}h</span>
        {esAdmin && (
          <button onClick={() => onCambio(emp)} className="w-8 h-8 grid place-items-center rounded-full text-amber-500 active:bg-amber-50 flex-shrink-0" title="Registrar cambio con historial" aria-label="Registrar cambio con historial">
            <FileText className="w-4 h-4" />
          </button>
        )}
      </div>
      <div className="px-2.5 pb-2.5 grid grid-cols-7 gap-1.5">
        {slots.map((s) => {
          if (s.fuera) return <div key={s.fecha} className="h-11 rounded-xl bg-slate-50/70 border border-dashed border-slate-100" aria-hidden="true" />;
          const codigo = turnosEmp?.[s.dia] || '';
          const turno = TURNO_MAP[codigo];
          const infoMod = celdasModificadas.get(`${emp.id}-${s.dia}`);
          return (
            <button
              key={s.fecha}
              data-celda={`${emp.id}-${s.dia}`}
              onClick={() => onDia(emp.id, s.fecha)}
              onKeyDown={(e) => onKey(e, emp.id, s.dia)}
              disabled={!rolHabilitado}
              aria-label={`${emp.nombre}, dia ${s.dia}: ${turno?.nombre || 'sin turno'}`}
              title={turno ? `${s.dia} · ${turno.nombre}${infoMod ? ` (antes: ${infoMod.turnoAnterior || infoMod.valorAnterior || 'vacio'})` : ''}` : `${s.dia} · sin turno`}
              style={turno ? { backgroundColor: turno.color, color: turno.texto, touchAction: 'manipulation' } : { touchAction: 'manipulation' }}
              className={`relative h-11 rounded-xl grid place-items-center font-extrabold select-none transition-[filter]
                ${turno ? 'shadow-[inset_0_0_0_1px_rgba(0,0,0,0.04)]' : s.esFinDeSemana ? 'bg-rose-50/40 border border-slate-100 text-slate-300' : 'bg-white border border-slate-200/70 text-slate-300'}
                ${rolHabilitado ? 'active:brightness-90' : ''}`}>
              {infoMod && <span className={`absolute top-1 right-1 w-1.5 h-1.5 rounded-full ${infoMod.tipo === 'solicitud' ? 'bg-sky-500' : 'bg-emerald-500'} ring-2 ring-white/70`} />}
              <span className={turno ? tamCodigo(codigo) : 'text-[13px] font-medium'}>{codigo || '·'}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
});

export const EsqueletoLista = ({ n = 5 }) => (
  <div className="space-y-2.5" aria-busy="true" aria-label="Cargando">
    {Array.from({ length: n }).map((_, i) => (
      <div key={i} className="bg-white rounded-2xl border border-slate-200/80 p-2.5 animate-pulse">
        <div className="flex items-center gap-2 mb-2.5">
          <div className="w-9 h-9 rounded-full bg-slate-100" />
          <div className="flex-1 space-y-1.5"><div className="h-3 w-2/3 bg-slate-100 rounded" /><div className="h-2.5 w-1/3 bg-slate-100 rounded" /></div>
        </div>
        <div className="grid grid-cols-7 gap-1.5">{Array.from({ length: 7 }).map((__, j) => <div key={j} className="h-11 rounded-xl bg-slate-100" />)}</div>
      </div>
    ))}
  </div>
);

// ============================================
// PALETA COMPLETA DE TURNOS (hoja inferior con buscador)
// ============================================
export const PaletaTurnos = ({ abierto, onClose, turnoActivo, onElegir }) => {
  const [q, setQ] = useState('');
  useEffect(() => { if (abierto) setQ(''); }, [abierto]);
  const lista = useMemo(() => {
    const t = q.trim().toUpperCase();
    const todos = TURNOS.map(x => TURNO_MAP[x.codigo] || x);
    return t ? todos.filter(x => x.codigo.toUpperCase().includes(t) || x.nombre.toUpperCase().includes(t)) : todos;
  }, [q]);
  return (
    <HojaInferior abierto={abierto} onClose={onClose} titulo="Elegir turno" subtitulo="Al tocar un dia se coloca el turno elegido">
      <div className="px-5 pb-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar turno (ej. vacaciones, N, 24)"
            className="w-full h-11 pl-9 pr-3 rounded-xl bg-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30" />
        </div>
      </div>
      <div className="px-5 pb-6 grid grid-cols-2 gap-2">
        {lista.map(t => {
          const activo = t.codigo === turnoActivo;
          return (
            <button key={t.codigo} onClick={() => { onElegir(t.codigo); onClose(); }}
              className={`flex items-center gap-2.5 p-2 rounded-2xl border text-left transition active:scale-95 ${activo ? 'border-emerald-500 ring-2 ring-emerald-100 bg-emerald-50/40' : 'border-slate-200 bg-white'}`}>
              <span className={`w-11 h-11 rounded-xl grid place-items-center font-extrabold flex-shrink-0 ${tamCodigo(t.codigo)}`} style={{ backgroundColor: t.color, color: t.texto }}>{t.codigo}</span>
              <span className="min-w-0">
                <span className="block text-[11px] font-bold text-slate-800 leading-tight line-clamp-2">{t.nombre}</span>
                <span className="block text-[10px] text-slate-400 mt-0.5">{t.horas ? `${t.horas} h` : 'sin horas'}</span>
              </span>
            </button>
          );
        })}
        {!lista.length && <p className="col-span-2 text-center text-sm text-slate-400 py-6">Sin coincidencias</p>}
      </div>
    </HojaInferior>
  );
};

// ============================================
// VISTA "MI ROL" (una sola persona)
// ============================================
export const VistaMiRol = ({ emp, turnosEmp = {}, anio, mes, celdasModificadas, compacto = false }) => {
  const celdas = useMemo(() => celdasMes(anio, mes), [anio, mes]);
  const hoy = new Date();
  const esMesActual = hoy.getMonth() + 1 === mes && hoy.getFullYear() === anio;
  const [diaSel, setDiaSel] = useState(esMesActual ? hoy.getDate() : 1);
  useEffect(() => { setDiaSel(esMesActual ? new Date().getDate() : 1); }, [anio, mes, esMesActual]);

  const total = new Date(anio, mes, 0).getDate();
  const resumen = useMemo(() => {
    let horas = 0, servicio = 0, francos = 0;
    const usados = new Map();
    for (let d = 1; d <= total; d++) {
      const c = turnosEmp[d] || '';
      const t = TURNO_MAP[c];
      if (!t) continue;
      usados.set(c, (usados.get(c) || 0) + 1);
      if (t.horas > 0) horas += t.horas;
      if (c === 'F' || c === 'FE') francos++;
      else if (t.horas > 0) servicio++;
    }
    return { horas, servicio, francos, usados: [...usados.entries()].sort((a, b) => b[1] - a[1]) };
  }, [turnosEmp, total]);

  // Proximos 7 dias desde hoy (o desde el 1 si no es el mes actual), dentro del mes.
  const desde = esMesActual ? hoy.getDate() : 1;
  const proximos = [];
  for (let d = desde; d <= Math.min(total, desde + 6); d++) proximos.push(d);

  const codSel = turnosEmp[diaSel] || '';
  const tSel = TURNO_MAP[codSel];
  const modSel = celdasModificadas?.get(`${emp.id}-${diaSel}`);

  return (
    <div className={compacto ? 'space-y-3 max-w-md w-full mx-auto' : 'flex-1 overflow-y-auto px-4 pt-4 pb-28 space-y-3 max-w-md w-full mx-auto'}>
      <div className="bg-white rounded-3xl border border-slate-200/80 p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl grid place-items-center text-white font-bold" style={{ backgroundColor: COLOR_PRIMARIO }}>{iniciales(emp.nombre)}</div>
          <div className="min-w-0">
            <p className="text-[15px] font-bold text-slate-900 truncate">{emp.nombre}</p>
            <p className="text-xs text-slate-500 truncate">{emp.grado}{emp.dni ? ` · DNI ${emp.dni}` : ''}</p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2 mt-4">
          {[
            { v: `${resumen.horas}h`, l: 'Horas', destacado: true },
            { v: resumen.servicio, l: 'Servicios' },
            { v: resumen.francos, l: 'Francos' },
          ].map(x => (
            <div key={x.l} className="rounded-2xl bg-slate-50 py-2.5 text-center">
              <p className="text-xl font-extrabold tabular-nums" style={x.destacado ? { color: COLOR_PRIMARIO } : { color: '#1e293b' }}>{x.v}</p>
              <p className="text-[11px] font-medium text-slate-500">{x.l}</p>
            </div>
          ))}
        </div>
      </div>

      {proximos.length > 0 && (
        <div className="bg-white rounded-3xl border border-slate-200/80 p-4 shadow-sm">
          <p className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-2.5 flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" />{esMesActual ? 'Próximos días' : 'Primeros días'}</p>
          <div className="flex gap-2 overflow-x-auto scrollbar-hide -mx-1 px-1">
            {proximos.map(d => {
              const c = turnosEmp[d] || '';
              const t = TURNO_MAP[c];
              const f = new Date(anio, mes - 1, d);
              const esHoy = esMesActual && d === hoy.getDate();
              return (
                <button key={d} onClick={() => setDiaSel(d)}
                  className={`flex-shrink-0 w-[68px] rounded-2xl p-2 text-center border transition-[filter] active:brightness-95 ${diaSel === d ? 'border-slate-500' : 'border-transparent'}`}
                  style={{ backgroundColor: t ? t.color : '#f8fafc', color: t ? t.texto : '#94a3b8' }}>
                  <p className="text-[10px] font-bold uppercase opacity-80">{esHoy ? 'Hoy' : SEMANA.find(s => s.dow === f.getDay())?.corto}</p>
                  <p className="text-lg font-extrabold leading-tight">{d}</p>
                  <p className={`font-extrabold ${c ? tamCodigo(c) : 'text-xs'}`}>{c || '—'}</p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="bg-white rounded-3xl border border-slate-200/80 p-3 shadow-sm">
        <div className="grid grid-cols-7 gap-1 mb-1.5">
          {SEMANA.map(s => (
            <div key={s.dow} className={`text-center text-[10px] font-bold uppercase ${s.dow === 0 || s.dow === 6 ? 'text-rose-400' : 'text-slate-400'}`}>{s.corto}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {celdas.map((c, i) => {
            if (!c) return <div key={`v${i}`} className="h-[52px]" />;
            const cod = turnosEmp[c.dia] || '';
            const t = TURNO_MAP[cod];
            const sel = diaSel === c.dia;
            const mod = celdasModificadas?.get(`${emp.id}-${c.dia}`);
            return (
              <button key={c.dia} onClick={() => setDiaSel(c.dia)} aria-label={`${fechaLarga(anio, mes, c.dia)}: ${t?.nombre || 'sin turno'}`}
                className={`relative h-[52px] rounded-xl flex flex-col items-center justify-center transition-[filter] active:brightness-95
                  ${sel ? 'ring-1 ring-inset ring-slate-500' : ''}
                  ${c.pasado && !sel ? 'opacity-55' : ''}`}
                style={{ backgroundColor: t ? t.color : (c.esFinDeSemana ? '#fff5f5' : '#f8fafc') }}>
                {mod && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-sky-500" />}
                <span className={`text-[11px] leading-none ${c.esHoy ? 'font-extrabold text-emerald-600' : `font-semibold ${t ? '' : c.esFinDeSemana ? 'text-rose-400' : 'text-slate-400'}`}`} style={t && !c.esHoy ? { color: t.texto, opacity: 0.75 } : undefined}>{c.dia}</span>
                {c.esHoy && <span className="absolute bottom-1 w-1 h-1 rounded-full bg-emerald-500" />}
                <span className={`font-extrabold leading-tight mt-0.5 ${cod ? tamCodigo(cod) : 'text-[11px] text-slate-300'}`} style={t ? { color: t.texto } : undefined}>{cod || '·'}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-3 rounded-2xl bg-slate-50 p-3 flex items-center gap-3">
          <span className={`w-11 h-11 rounded-xl grid place-items-center font-extrabold flex-shrink-0 ${codSel ? tamCodigo(codSel) : 'text-sm text-slate-300'}`}
            style={tSel ? { backgroundColor: tSel.color, color: tSel.texto } : { backgroundColor: '#fff' }}>{codSel || '—'}</span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-500 capitalize">{fechaLarga(anio, mes, diaSel)}</p>
            <p className="text-sm font-bold text-slate-900 truncate">{tSel ? tSel.nombre : 'Sin turno asignado'}{tSel?.horas ? <span className="font-medium text-slate-500"> · {tSel.horas} h</span> : null}</p>
            {modSel && <p className="text-[11px] text-sky-700 mt-0.5">Modificado: {modSel.turnoAnterior || modSel.valorAnterior || 'vacío'} → {modSel.turnoNuevo || modSel.valorNuevo || 'vacío'}</p>}
          </div>
        </div>
      </div>

      {resumen.usados.length > 0 && (
        <div className="bg-white rounded-3xl border border-slate-200/80 p-4 shadow-sm">
          <p className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-2.5">Leyenda de {MESES[mes - 1].toLowerCase()}</p>
          <div className="space-y-1.5">
            {resumen.usados.map(([c, n]) => {
              const t = TURNO_MAP[c];
              return (
                <div key={c} className="flex items-center gap-2.5">
                  <span className={`w-9 h-7 rounded-lg grid place-items-center font-extrabold ${tamCodigo(c)}`} style={{ backgroundColor: t.color, color: t.texto }}>{c}</span>
                  <span className="text-xs font-semibold text-slate-700 flex-1 truncate">{t.nombre}</span>
                  <span className="text-xs font-bold text-slate-500 tabular-nums">{n} {n === 1 ? 'día' : 'días'}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      <p className="text-center text-[11px] text-slate-400">{MESES_CORTOS[mes - 1]} {anio} · semana de lunes a domingo</p>
    </div>
  );
};

// ============================================
// SELECTOR DE AREA (admin): hoja con buscador, nombres largos sin desbordar
// ============================================
export const SelectorArea = ({ abierto, onClose, areas, valor, total, onElegir }) => {
  const [q, setQ] = useState('');
  useEffect(() => { if (abierto) setQ(''); }, [abierto]);
  const lista = useMemo(() => {
    const t = q.trim().toUpperCase();
    return t ? areas.filter(([a]) => a.toUpperCase().includes(t)) : areas;
  }, [areas, q]);
  const Opcion = ({ id, nombre, n }) => {
    const activo = valor === id;
    return (
      <button type="button" onClick={() => { onElegir(id); onClose(); }} aria-pressed={activo}
        className={`w-full min-h-[48px] px-3 py-2 rounded-xl flex items-center gap-3 text-left ${activo ? 'bg-emerald-50' : 'active:bg-slate-50'}`}>
        <span className={`flex-1 min-w-0 text-[14px] leading-snug break-words ${activo ? 'font-bold text-emerald-800' : 'font-medium text-slate-800'}`}>{nombre}</span>
        <span className="text-[12px] text-slate-400 tabular-nums flex-shrink-0">{n}</span>
        {activo && <Check className="w-4 h-4 text-emerald-600 flex-shrink-0" />}
      </button>
    );
  };
  return (
    <HojaInferior abierto={abierto} onClose={onClose} titulo="Filtrar por área">
      <div className="px-5 pb-2">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar área"
            className="w-full h-11 pl-9 pr-3 rounded-xl bg-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30" />
        </div>
      </div>
      <div className="px-3 pb-5">
        {!q && <Opcion id="TODAS" nombre="Todas las áreas" n={total} />}
        {lista.map(([a, n]) => <Opcion key={a} id={a} nombre={a} n={n} />)}
        {!lista.length && <p className="text-center text-sm text-slate-400 py-6">Sin coincidencias</p>}
      </div>
    </HojaInferior>
  );
};

// ============================================
// FRANJA "HOY": guardia (oficial de permanencia y clase de dia) y ausentes
// (vacaciones / descanso medico). Discreta; abre parte diario o el reporte.
// ============================================
export const FranjaGuardia = ({ guardia = [], ausentes = null, onAbrir, onAusencias }) => {
  const hayAusentes = !!ausentes && (ausentes.VAC.length > 0 || ausentes.DM.length > 0);
  if (!guardia.length && !hayAusentes) return null;
  return (
    <div className="w-full bg-white border-b border-slate-200 flex items-stretch">
      {guardia.length > 0 && (
        <button type="button" onClick={onAbrir} aria-label="De guardia hoy: ver parte diario"
          className="flex-1 min-w-0 px-3 py-2 flex items-center gap-2 text-left active:bg-slate-50">
          <ShieldCheck className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          <span className="flex-1 min-w-0 flex gap-3 overflow-x-auto scrollbar-hide">
            {guardia.map(({ codigo, persona }) => {
              const e = ETIQUETA_GUARDIA[codigo];
              const cargo = codigo === 'CD' ? 'Clase de día' : `Permanencia${e.detalle ? ` ${e.detalle.toLowerCase()}` : ''}`;
              return (
                <span key={`${codigo}-${persona.id}`} className="flex-shrink-0 text-[12px] leading-tight">
                  <span className="text-slate-500">{cargo}: </span>
                  <span className="font-semibold text-slate-800">{persona.grado} {persona.nombre}</span>
                </span>
              );
            })}
          </span>
        </button>
      )}
      {hayAusentes && (
        <button type="button" onClick={onAusencias} aria-label="Vacaciones y descansos del mes"
          className={`flex-shrink-0 px-3 py-2 flex items-center gap-2 text-[12px] font-semibold text-slate-700 active:bg-slate-50 ${guardia.length ? 'border-l border-slate-200' : 'flex-1'}`}>
          <Umbrella className="w-4 h-4 text-slate-500" />
          <span className="flex items-center gap-1" title="Vacaciones"><span className="w-2 h-2 rounded-full bg-[#FF0000]" />{ausentes.VAC.length}</span>
          <span className="flex items-center gap-1" title="Descanso médico"><span className="w-2 h-2 rounded-full bg-[#D08AFF]" />{ausentes.DM.length}</span>
          {!guardia.length && <span className="text-slate-500 font-medium">vacaciones / descanso médico hoy</span>}
          <ChevronRight className="w-4 h-4 text-slate-300" />
        </button>
      )}
    </div>
  );
};
