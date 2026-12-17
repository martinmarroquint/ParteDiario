// src/components/ocr/ModalAusencias.jsx
// Reporte del mes: quienes estan de vacaciones o con descanso medico, con sus
// periodos. Se calcula del rol ya cargado (no consulta al servidor).

import React, { useMemo, useState } from 'react';
import { Umbrella, Search, X, CalendarCheck, ChevronRight } from 'lucide-react';
import ModalBase, { claseInput } from '../ui/ModalBase';
import { MESES, iniciales } from './constantes';
import { TIPOS_AUSENCIA, periodosDelMes } from './ausencias';
import { ahoraLima } from '../../utils/fechaLima';
import { ModalSaldoVacaciones } from './SaldoVacaciones';

// `personal` ya llega filtrado a lo que la cuenta puede ver (ausencias.personalAusenciasVisible).
// El desplegable de areas y el saldo por persona son solo del administrador.
const ModalAusencias = ({ isOpen, onClose, personal = [], turnos = {}, mes, anio, areaInicial = '', todasLasAreas = false }) => {
  const [tipo, setTipo] = useState('VAC');
  const [q, setQ] = useState('');
  const [area, setArea] = useState(todasLasAreas ? areaInicial : '');
  const [verSaldo, setVerSaldo] = useState(false);

  const totalDias = new Date(anio, mes, 0).getDate();
  const hoy = ahoraLima();
  const diaHoy = hoy.getMonth() + 1 === Number(mes) && hoy.getFullYear() === Number(anio) ? hoy.getDate() : null;

  const areas = useMemo(() => [...new Set(personal.map(p => String(p.area || '').trim()).filter(a => a && a !== 'SIN_SERVICIO'))].sort(), [personal]);
  const periodos = useMemo(() => periodosDelMes(personal, turnos, totalDias), [personal, turnos, totalDias]);

  const filtrados = useMemo(() => {
    const t = q.trim().toLowerCase();
    return periodos.filter(p => (!area || String(p.persona.area || '').trim() === area)
      && (!t || `${p.persona.nombre} ${p.persona.grado} ${p.persona.area}`.toLowerCase().includes(t)));
  }, [periodos, area, q]);

  const conteo = (k) => {
    const lista = filtrados.filter(p => p.tipo === k);
    return { periodos: lista.length, personas: new Set(lista.map(p => p.persona.id)).size, hoy: diaHoy ? lista.filter(p => p.desde <= diaHoy && diaHoy <= p.hasta).length : 0 };
  };
  const lista = filtrados.filter(p => p.tipo === tipo);
  // Mes actual: primero quienes estan ausentes HOY, luego los proximos y al
  // final los que ya terminaron. Otro mes: por fecha de inicio.
  const grupos = diaHoy
    ? [
      { k: 'hoy', titulo: 'Hoy', items: lista.filter(p => p.desde <= diaHoy && diaHoy <= p.hasta) },
      { k: 'prox', titulo: 'Próximos', items: lista.filter(p => p.desde > diaHoy) },
      { k: 'pas', titulo: 'Ya terminaron', items: lista.filter(p => p.hasta < diaHoy) },
    ].filter(g => g.items.length)
    : [{ k: 'mes', titulo: '', items: lista }];

  if (!isOpen) return null;
  if (verSaldo) {
    return <ModalSaldoVacaciones isOpen onClose={() => setVerSaldo(false)} anio={Number(anio)} areaInicial={area} />;
  }
  return (
    <ModalBase onClose={onClose} titulo="Vacaciones y descansos" subtitulo={`${MESES[mes - 1]} ${anio}`} icono={Umbrella}
      ancho="sm:max-w-3xl" pantallaCompleta z="z-[320]" cuerpoClassName="p-0" fondoCuerpo="bg-slate-50">
      <div className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur border-b border-slate-200 px-4 sm:px-5 py-3 space-y-2.5">
        <div className="grid grid-cols-2 gap-2">
          {TIPOS_AUSENCIA.map(t => {
            const c = conteo(t.k);
            const activo = tipo === t.k;
            return (
              <button key={t.k} type="button" onClick={() => setTipo(t.k)} aria-pressed={activo}
                className={`rounded-2xl border p-3 text-left transition ${activo ? 'bg-white border-slate-900 ring-1 ring-slate-900' : 'bg-white border-slate-200'}`}>
                <span className="flex items-center gap-2 text-[13px] font-bold text-slate-800">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: t.color }} />{t.label}
                </span>
                <span className="block text-[22px] font-extrabold text-slate-900 tabular-nums leading-tight mt-1">{c.personas}</span>
                <span className="block text-[12px] text-slate-500">{c.personas === 1 ? 'persona' : 'personas'} en el mes{diaHoy ? ` · ${c.hoy} hoy` : ''}</span>
              </button>
            );
          })}
        </div>
        {todasLasAreas && (
        <button type="button" onClick={() => setVerSaldo(true)}
          className="flex w-full items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left text-[13px] font-semibold text-slate-700 hover:bg-slate-50">
          <CalendarCheck className="h-4 w-4 text-slate-400" aria-hidden="true" />
          <span className="flex-1">Vacaciones {anio}: saldo por persona</span>
          <span className="text-[12px] font-normal text-slate-400">30 días por persona</span>
          <ChevronRight className="h-4 w-4 text-slate-300" aria-hidden="true" />
        </button>
        )}
        <div className="flex gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar persona" className={`${claseInput} pl-10 pr-9`} />
            {q && <button onClick={() => setQ('')} aria-label="Limpiar" className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 grid place-items-center text-slate-400"><X className="w-4 h-4" /></button>}
          </div>
          {todasLasAreas && areas.length > 1 && (
            <select value={area} onChange={e => setArea(e.target.value)} aria-label="Filtrar por área" className={`${claseInput} !w-auto max-w-[45%] truncate`}>
              <option value="">Todas las áreas</option>
              {areas.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          )}
        </div>
      </div>

      <div className="p-4 sm:p-5">
        {lista.length === 0 ? (
          <p className="py-12 text-center text-[14px] text-slate-400">Nadie con {TIPOS_AUSENCIA.find(t => t.k === tipo).label.toLowerCase()} en este mes{area ? ` en ${area}` : ''}.</p>
        ) : (
          <div className="space-y-4">
            {grupos.map(g => (
              <section key={g.k} aria-label={g.titulo || undefined}>
                {g.titulo && (
                  <p className={`mb-1.5 px-1 text-[12px] font-bold uppercase tracking-wide ${g.k === 'hoy' ? 'text-emerald-700' : 'text-slate-500'}`}>
                    {g.titulo} <span className="font-semibold text-slate-400">({g.items.length})</span>
                  </p>
                )}
                <ul className={`bg-white rounded-2xl border divide-y divide-slate-100 overflow-hidden ${g.k === 'hoy' ? 'border-emerald-200' : 'border-slate-200'} ${g.k === 'pas' ? 'opacity-70' : ''}`}>
                  {g.items.map((p, i) => {
                    const restantes = g.k === 'hoy' ? p.hasta - diaHoy : null;
                    return (
                      <li key={`${p.persona.id}-${p.desde}-${i}`} className="px-3.5 py-3 flex items-center gap-3">
                        <span className="w-10 h-10 rounded-xl bg-slate-100 text-slate-500 grid place-items-center text-[12px] font-extrabold flex-shrink-0">{iniciales(p.persona.nombre)}</span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[14px] font-bold text-slate-900 leading-tight">{p.persona.nombre}</p>
                          <p className="text-[12px] text-slate-500 truncate">{p.persona.grado} · {p.persona.area}</p>
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className="text-[13px] font-bold text-slate-800 tabular-nums">{p.desde === p.hasta ? `Día ${p.desde}` : `${p.desde} al ${p.hasta}`}</p>
                          <p className="text-[12px] text-slate-500">
                            {g.k === 'hoy'
                              ? (restantes === 0 ? 'Último día hoy' : `Retorna el ${p.hasta + 1 <= totalDias ? p.hasta + 1 : 'próximo mes'}`)
                              : `${p.dias} ${p.dias === 1 ? 'día' : 'días'}`}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
        <p className="mt-3 text-[12px] text-slate-400">Según el rol de {MESES[mes - 1]} {anio}. Vacaciones incluye el permiso a cuenta de vacaciones.</p>
      </div>
    </ModalBase>
  );
};

export default ModalAusencias;
