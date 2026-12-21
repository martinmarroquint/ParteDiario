// src/components/ocr/FranjaGuardiaWeb.jsx
// Franja "Hoy" de escritorio: quien esta de guardia (oficial de permanencia y
// clase de dia) y cuantos estan de vacaciones o con descanso medico.
// Abre el parte diario o el reporte de vacaciones/descansos del mes.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ShieldCheck, ChevronRight, ChevronDown, Umbrella, CalendarCheck, Stethoscope, GitCompare, BarChart3, ShieldAlert } from 'lucide-react';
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
const ModalReporteExoneraciones = diferido(() => import('./ReporteExoneraciones'));
const ModalReporteMedicos = diferido(() => import('./ReporteMedicos'));

// Desplegable con los reportes anuales (antes eran tres botones sueltos que
// ocupaban casi toda la franja).
const MenuReportes = ({ anio, items }) => {
  const [abierto, setAbierto] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!abierto) return undefined;
    const fuera = (e) => { if (ref.current && !ref.current.contains(e.target)) setAbierto(false); };
    const tecla = (e) => { if (e.key === 'Escape') setAbierto(false); };
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', tecla); };
  }, [abierto]);
  return (
    <div ref={ref} className="relative flex-shrink-0">
      <button type="button" onClick={() => setAbierto(a => !a)} aria-haspopup="menu" aria-expanded={abierto}
        className={`flex items-center gap-1.5 h-7 px-2.5 rounded-lg border text-slate-700 ${abierto ? 'border-emerald-300 bg-emerald-50' : 'border-slate-200 hover:bg-slate-50'}`}>
        <BarChart3 className="w-3.5 h-3.5 text-slate-500" />
        <span className="font-semibold">Reportes {anio}</span>
        <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${abierto ? 'rotate-180' : ''}`} />
      </button>
      {abierto && (
        <div role="menu" className="absolute right-0 top-full mt-1 w-64 bg-white rounded-xl shadow-xl border border-slate-100 py-1.5 z-40">
          {items.map(({ id, icono: Icono, texto, detalle, onClick }) => (
            <button key={id} type="button" role="menuitem" onClick={() => { setAbierto(false); onClick(); }}
              className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-slate-50">
              <Icono className="w-4 h-4 text-slate-500 flex-shrink-0" />
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold text-slate-800 leading-tight">{texto}</span>
                <span className="block text-[11px] text-slate-500 leading-tight mt-0.5">{detalle}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

// personalAusencias: a quienes puede ver de vacaciones/descanso (null = nadie,
// se oculta el boton). verTodasAreas: solo el administrador.
const FranjaGuardiaWeb = ({ personal = [], personalAusencias = null, verTodasAreas = false, turnos = {}, mes, anio, areaInicial = '', puedeReportes = false }) => {
  const [parteAbierto, setParteAbierto] = useState(false);
  const [ausenciasAbierto, setAusenciasAbierto] = useState(false);
  const [saldoAbierto, setSaldoAbierto] = useState(false);
  const [descansosAbierto, setDescansosAbierto] = useState(false);
  const [cambiosAbierto, setCambiosAbierto] = useState(false);
  const [exoAbierto, setExoAbierto] = useState(false);
  const [medicosAbierto, setMedicosAbierto] = useState(false);

  // Rueda del mouse sobre los nombres de la guardia: desplaza de lado.
  // Solo intercepta mientras queda recorrido; en el borde la rueda vuelve a
  // mover la pagina. Va con addEventListener porque el onWheel de React es
  // pasivo y no permite preventDefault.
  const nombresRef = useRef(null);
  const [desborde, setDesborde] = useState({ izq: false, der: false });
  const medirDesborde = () => {
    const el = nombresRef.current;
    if (!el) return;
    const izq = el.scrollLeft > 2;
    const der = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    // Mismo valor -> mismo objeto: no provoca otro render.
    setDesborde(prev => (prev.izq === izq && prev.der === der ? prev : { izq, der }));
  };
  useEffect(() => {
    const el = nombresRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (el.scrollWidth <= el.clientWidth) return;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const alInicio = el.scrollLeft <= 0 && delta < 0;
      const alFinal = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 && delta > 0;
      if (alInicio || alFinal) return;
      e.preventDefault();
      el.scrollLeft += delta;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('scroll', medirDesborde, { passive: true });
    window.addEventListener('resize', medirDesborde);
    medirDesborde();
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('scroll', medirDesborde);
      window.removeEventListener('resize', medirDesborde);
    };
  });
  const { guardia, ausentes } = useMemo(() => {
    const hoy = ahoraLima();
    if (hoy.getMonth() + 1 !== Number(mes) || hoy.getFullYear() !== Number(anio)) return { guardia: [], ausentes: null };
    const d = hoy.getDate();
    const turnoDe = (p) => turnos[p.id]?.[d] || '';
    return { guardia: personasDeGuardia(personal, turnoDe), ausentes: personalAusencias ? ausentesDelDia(personalAusencias, turnoDe) : null };
  }, [personal, personalAusencias, turnos, mes, anio]);

  return (
    <>
      <div className="print:hidden bg-white border-b border-slate-200 px-4 py-1.5 flex items-center gap-3 text-[12px]">
        {guardia.length > 0 && (
          <>
            <span className="flex items-center gap-1.5 font-semibold text-emerald-700 flex-shrink-0">
              <ShieldCheck className="w-4 h-4" /> Permanencia hoy
            </span>
            <span className="relative min-w-0 flex">
              <span ref={nombresRef}
                title={desborde.izq || desborde.der ? 'Gire la rueda del mouse para ver todos' : undefined}
                className="min-w-0 flex items-center gap-4 overflow-x-auto scrollbar-none">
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
              {/* Degradados: indican que hay mas nombres a los lados */}
              {desborde.izq && <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-6 bg-gradient-to-r from-white to-transparent" />}
              {desborde.der && <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-white to-transparent" />}
            </span>
            <button type="button" onClick={() => setParteAbierto(true)}
              className="flex-shrink-0 flex items-center gap-0.5 font-semibold text-emerald-700 hover:underline">
              Parte diario <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </>
        )}
        <span className="flex-1" />
        {personalAusencias && (
        <button type="button" onClick={() => setAusenciasAbierto(true)} title="Vacaciones y descansos del mes"
          className="flex-shrink-0 flex items-center gap-2 h-7 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700">
          <Umbrella className="w-3.5 h-3.5 text-slate-500" />
          {ausentes ? TIPOS_AUSENCIA.map(t => (
            <span key={t.k} className="flex items-center gap-1 whitespace-nowrap">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: t.color }} />
              <span className="hidden xl:inline">{t.label}:</span>
              <span className="xl:hidden">{t.k === 'DM' ? 'DM' : 'Vac.'}</span>
              <strong>{ausentes[t.k].length}</strong>
            </span>
          )) : <span className="font-semibold">Vacaciones y descansos del mes</span>}
          <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
        </button>
        )}
        {/* Usuario basico: sin reportes de vacaciones/descansos del personal */}
        {personalAusencias && <MenuReportes anio={anio} items={[
          { id: 'saldo', icono: CalendarCheck, texto: `Vacaciones ${anio}`, detalle: 'Saldo anual: 30 días por persona', onClick: () => setSaldoAbierto(true) },
          ...(puedeReportes ? [
            { id: 'descansos', icono: Stethoscope, texto: `Descansos médicos ${anio}`, detalle: 'Días y episodios por persona', onClick: () => setDescansosAbierto(true) },
            { id: 'exoneraciones', icono: ShieldAlert, texto: `Exoneraciones ${anio}`, detalle: 'Esfuerzo físico: veces y días por persona', onClick: () => setExoAbierto(true) },
            { id: 'medicos', icono: Stethoscope, texto: `Médicos ${anio}`, detalle: 'Ranking: descansos y exoneraciones otorgados', onClick: () => setMedicosAbierto(true) },
            { id: 'cambios', icono: GitCompare, texto: `Cambios de turno ${anio}`, detalle: 'Cambios aprobados por persona', onClick: () => setCambiosAbierto(true) },
          ] : []),
        ]} />}
      </div>
      <Diferido abierto={cambiosAbierto}>
        <ModalReporteCambios isOpen={cambiosAbierto} onClose={() => setCambiosAbierto(false)} anio={Number(anio)} areaInicial={areaInicial} />
      </Diferido>
      <Diferido abierto={medicosAbierto}>
        <ModalReporteMedicos isOpen={medicosAbierto} onClose={() => setMedicosAbierto(false)} anio={Number(anio)} />
      </Diferido>
      <Diferido abierto={exoAbierto}>
        <ModalReporteExoneraciones isOpen={exoAbierto} onClose={() => setExoAbierto(false)} anio={Number(anio)} areaInicial={areaInicial} />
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
          personal={personalAusencias || []} turnos={turnos} mes={mes} anio={anio}
          areaInicial={verTodasAreas ? areaInicial : ''} todasLasAreas={verTodasAreas} />
      </Diferido>
    </>
  );
};

export default FranjaGuardiaWeb;
