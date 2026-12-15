// src/components/ocr/FranjaGuardiaWeb.jsx
// Franja "Hoy" de escritorio: quien esta de guardia (oficial de permanencia y
// clase de dia) y cuantos estan de vacaciones o con descanso medico.
// Abre el parte diario o el reporte de vacaciones/descansos del mes.

import React, { useMemo, useState } from 'react';
import { ShieldCheck, ChevronRight, Umbrella, CalendarCheck, Stethoscope, GitCompare } from 'lucide-react';
import { personasDeGuardia, ETIQUETA_GUARDIA } from './guardia';
import { ausentesDelDia, TIPOS_AUSENCIA } from './ausencias';
import Diferido, { diferido } from '../ui/Diferido';
import { ahoraLima } from '../../utils/fechaLima';
// Modales con carga diferida: su codigo se descarga al abrirlos.
const ModalParteDiario = diferido(() => import('./roleservicio/ModalParteDiario'));
const ModalAusencias = diferido(() => import('./ModalAusencias'));
const ModalSaldoVacaciones = diferido(() => import('./SaldoVacaciones'));
const ModalReporteDescansos = diferido(() => import('./ReporteDescansos'));
const ModalReporteCambios = diferido(() => import('./ReporteCambios'));

const FranjaGuardiaWeb = ({ personal = [], turnos = {}, mes, anio, areaInicial = '', puedeReportes = false }) => {
  const [parteAbierto, setParteAbierto] = useState(false);
  const [ausenciasAbierto, setAusenciasAbierto] = useState(false);
  const [saldoAbierto, setSaldoAbierto] = useState(false);
  const [descansosAbierto, setDescansosAbierto] = useState(false);
  const [cambiosAbierto, setCambiosAbierto] = useState(false);
  const { guardia, ausentes } = useMemo(() => {
    const hoy = ahoraLima();
    if (hoy.getMonth() + 1 !== Number(mes) || hoy.getFullYear() !== Number(anio)) return { guardia: [], ausentes: null };
    const d = hoy.getDate();
    const turnoDe = (p) => turnos[p.id]?.[d] || '';
    return { guardia: personasDeGuardia(personal, turnoDe), ausentes: ausentesDelDia(personal, turnoDe) };
  }, [personal, turnos, mes, anio]);

  return (
    <>
      <div className="print:hidden bg-white border-b border-slate-200 px-4 py-1.5 flex items-center gap-3 text-[12px]">
        {guardia.length > 0 && (
          <>
            <span className="flex items-center gap-1.5 font-semibold text-emerald-700 flex-shrink-0">
              <ShieldCheck className="w-4 h-4" /> De guardia hoy
            </span>
            <span className="min-w-0 flex items-center gap-4 overflow-x-auto scrollbar-none">
              {guardia.map(({ codigo, persona }) => {
                const e = ETIQUETA_GUARDIA[codigo];
                return (
                  <span key={`${codigo}-${persona.id}`} className="flex-shrink-0 whitespace-nowrap">
                    <span className="text-slate-500">{e.titulo}{e.detalle ? ` (${e.detalle.toLowerCase()})` : ''}: </span>
                    <span className="font-semibold text-slate-800">{persona.grado} {persona.nombre}</span>
                  </span>
                );
              })}
            </span>
            <button type="button" onClick={() => setParteAbierto(true)}
              className="flex-shrink-0 flex items-center gap-0.5 font-semibold text-emerald-700 hover:underline">
              Parte diario <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </>
        )}
        <span className="flex-1" />
        <button type="button" onClick={() => setAusenciasAbierto(true)} title="Vacaciones y descansos del mes"
          className="flex-shrink-0 flex items-center gap-2 h-7 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700">
          <Umbrella className="w-3.5 h-3.5 text-slate-500" />
          {ausentes ? TIPOS_AUSENCIA.map(t => (
            <span key={t.k} className="flex items-center gap-1 whitespace-nowrap">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: t.color }} />
              {t.label}: <strong>{ausentes[t.k].length}</strong>
            </span>
          )) : <span className="font-semibold">Vacaciones y descansos del mes</span>}
          <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
        </button>
        <button type="button" onClick={() => setSaldoAbierto(true)} title={`Saldo anual de vacaciones ${anio} (30 días por persona)`}
          className="flex-shrink-0 flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700">
          <CalendarCheck className="w-3.5 h-3.5 text-slate-500" />
          <span className="font-semibold">Vacaciones {anio}</span>
          <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
        </button>
        {puedeReportes && (
          <button type="button" onClick={() => setDescansosAbierto(true)} title={`Descansos médicos del año ${anio}`}
            className="flex-shrink-0 flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700">
            <Stethoscope className="w-3.5 h-3.5 text-slate-500" />
            <span className="font-semibold">Descansos médicos {anio}</span>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
          </button>
        )}
        {puedeReportes && (
          <button type="button" onClick={() => setCambiosAbierto(true)} title={`Cambios de turno del año ${anio} por persona`}
            className="flex-shrink-0 flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700">
            <GitCompare className="w-3.5 h-3.5 text-slate-500" />
            <span className="font-semibold">Cambios de turno {anio}</span>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
          </button>
        )}
      </div>
      <Diferido abierto={cambiosAbierto}>
        <ModalReporteCambios isOpen={cambiosAbierto} onClose={() => setCambiosAbierto(false)} anio={Number(anio)} areaInicial={areaInicial} />
      </Diferido>
      <Diferido abierto={descansosAbierto}>
        <ModalReporteDescansos isOpen={descansosAbierto} onClose={() => setDescansosAbierto(false)} anio={Number(anio)} areaInicial={areaInicial} />
      </Diferido>
      <Diferido abierto={saldoAbierto}>
        <ModalSaldoVacaciones isOpen={saldoAbierto} onClose={() => setSaldoAbierto(false)} anio={Number(anio)} areaInicial={areaInicial} />
      </Diferido>
      <Diferido abierto={parteAbierto}>
        <ModalParteDiario isOpen={parteAbierto} onClose={() => setParteAbierto(false)} />
      </Diferido>
      <Diferido abierto={ausenciasAbierto}>
        <ModalAusencias isOpen={ausenciasAbierto} onClose={() => setAusenciasAbierto(false)}
          personal={personal} turnos={turnos} mes={mes} anio={anio} areaInicial={areaInicial} />
      </Diferido>
    </>
  );
};

export default FranjaGuardiaWeb;
