// src/components/ocr/movil/FichaPersona.jsx
// FICHA DE UNA PERSONA (celular, admin y jefes): su rol del mes tal como lo ve
// ella en "Mi rol", con navegacion entre meses, y su resumen del año
// (vacaciones, descansos medicos, exoneraciones, cambios de turno).
// Solo consulta, con la sesion propia: nunca "entra como" esa persona (las
// firmas y la auditoria quedarian a nombre equivocado).
import React, { useEffect, useMemo, useState } from 'react';
import { ShieldAlert, Repeat, Stethoscope, CalendarDays, UserX, Loader2 } from 'lucide-react';
import ModalBase, { claseBotonSecundario } from '../../ui/ModalBase';
import { readSheet, hojaVecina, parseHoja, nombreHoja, MESES, aniosDeHojas, mesesDeAnio } from '../constantes';
import { parsearHojaMes, esFilaPropia, mismoDni } from '../services/rolMes';
import { esDePersona, diasExoneradosDelMes, fechaCorta } from '../services/exoneraciones';
import { apiClient } from '../services/apiClient';
import Diferido, { diferido } from '../../ui/Diferido';
import { VistaMiRol, NavegadorMes, SelectorMes } from './MovilUI';

const TarjetaMiSaldo = diferido(() => import('../SaldoVacaciones').then(m => ({ default: m.TarjetaMiSaldo })));

const esBaja = (area) => String(area || '').trim().toUpperCase().replace(/\s+/g, '_') === 'SIN_SERVICIO';

/** Bloque del resumen anual. */
const Bloque = ({ icono: Icono, titulo, children, accion }) => (
  <section className="rounded-3xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
    <div className="mb-1.5 flex items-center justify-between gap-2">
      <h4 className="flex items-center gap-1.5 text-[12px] font-bold text-slate-600"><Icono className="h-3.5 w-3.5 text-slate-400" />{titulo}</h4>
      {accion}
    </div>
    {children}
  </section>
);

const FichaPersona = ({
  emp, onClose, hojaInicial, hojasDisponibles = [], turnosIniciales = {}, celdasModificadas,
  exoneraciones = [], onDescanso = null, onExoneracion = null,
}) => {
  const [hoja, setHoja] = useState(hojaInicial);
  const [turnosEmp, setTurnosEmp] = useState(turnosIniciales);
  const [cargando, setCargando] = useState(false);
  const [sinFila, setSinFila] = useState(false);
  const [selector, setSelector] = useState(false);
  const [cambios, setCambios] = useState({ cargando: true, persona: null, error: false });
  const info = parseHoja(hoja) || {};
  const { mes, anio } = info;

  // Otro mes: se lee esa pestaña y se busca a la persona (DNI primero; la fila
  // puede no ser la misma de un mes a otro).
  useEffect(() => {
    if (hoja === hojaInicial) { setTurnosEmp(turnosIniciales); setSinFila(false); return undefined; }
    let vivo = true;
    setCargando(true);
    (async () => {
      try {
        const rows = await readSheet(hoja, 'A:AJ');
        const { todos, turnos } = parsearHojaMes(rows, new Date(anio, mes, 0).getDate());
        const fila = todos.find(p => esFilaPropia(p, emp));
        if (!vivo) return;
        setTurnosEmp(fila ? turnos[fila.id] || {} : {});
        setSinFila(!fila);
      } catch {
        if (vivo) { setTurnosEmp({}); setSinFila(true); }
      } finally {
        if (vivo) setCargando(false);
      }
    })();
    return () => { vivo = false; };
  }, [hoja, hojaInicial, turnosIniciales, emp, anio, mes]);

  // Cambios de turno del año de esta persona (reporte anual; jefes: su area).
  useEffect(() => {
    let vivo = true;
    setCambios({ cargando: true, persona: null, error: false });
    apiClient.getReporteCambios(anio)
      .then(r => {
        if (!vivo) return;
        const persona = (r?.personas || []).find(p => (p.dni && emp.dni ? mismoDni(p.dni, emp.dni) : esFilaPropia(p, emp))) || null;
        setCambios({ cargando: false, persona, error: false });
      })
      .catch(() => vivo && setCambios({ cargando: false, persona: null, error: true }));
    return () => { vivo = false; };
  }, [anio, emp]);

  const exosAnio = useMemo(() => exoneraciones
    .filter(e => esDePersona(e, emp))
    .sort((a, b) => (a.desde < b.desde ? 1 : -1)), [exoneraciones, emp]);
  const vigente = exosAnio.find(e => e.vigente);
  const diasExo = useMemo(() => diasExoneradosDelMes([emp], exoneraciones, anio, mes).get(emp.id) || null, [emp, exoneraciones, anio, mes]);

  const previa = hojaVecina(hojasDisponibles, hoja, -1);
  const siguiente = hojaVecina(hojasDisponibles, hoja, 1);
  const baja = esBaja(emp.area);
  const pc = cambios.persona;

  return (
    <ModalBase
      onClose={onClose}
      titulo={emp.nombre}
      subtitulo={[emp.grado, emp.dni ? `DNI ${emp.dni}` : '', emp.area].filter(Boolean).join(' · ')}
      icono={CalendarDays}
      ancho="sm:max-w-md"
      pantallaCompleta
      z="z-[320]"
      cuerpoClassName="p-0"
      fondoCuerpo="bg-slate-50"
      pie={(onDescanso || onExoneracion) && !baja ? (
        <div className="flex gap-2">
          {onDescanso && <button type="button" onClick={() => onDescanso(emp)} className={`${claseBotonSecundario} flex-1 !text-[13px]`}><Stethoscope className="h-4 w-4" /> Descanso médico</button>}
          {onExoneracion && <button type="button" onClick={() => onExoneracion(emp)} className={`${claseBotonSecundario} flex-1 !text-[13px]`}><ShieldAlert className="h-4 w-4" /> Exoneración</button>}
        </div>
      ) : null}
    >
      <div className="space-y-3 px-4 py-4">
        {baja && (
          <p className="flex items-center gap-2 rounded-2xl border border-slate-300 bg-slate-100 px-3 py-2 text-[13px] font-semibold text-slate-700">
            <UserX className="h-4 w-4" /> Dado de baja: no figura en los roles ni en el rancho.
          </p>
        )}
        {vigente && (
          <p className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] font-semibold text-amber-900">
            <ShieldAlert className="h-4 w-4 flex-shrink-0" /> Exonerado de esfuerzo físico hasta el {fechaCorta(vigente.hasta)}.
          </p>
        )}

        <NavegadorMes mes={mes} anio={anio}
          onPrev={() => previa && setHoja(previa)} onNext={() => siguiente && setHoja(siguiente)}
          puedePrev={!!previa} puedeNext={!!siguiente}
          onAbrirSelector={() => setSelector(true)} mostrarHoy={hoja !== hojaInicial} onHoy={() => setHoja(hojaInicial)} />
        <SelectorMes abierto={selector} onClose={() => setSelector(false)} mes={mes} anio={anio}
          anios={aniosDeHojas(hojasDisponibles)} mesesDisponibles={(a) => mesesDeAnio(hojasDisponibles, a)}
          onElegir={(m, a) => setHoja(nombreHoja(m, a))} z="z-[330]" />

        {cargando ? (
          <div className="flex h-60 items-center justify-center rounded-3xl bg-white text-[13px] text-slate-500"><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Cargando {MESES[mes - 1]?.toLowerCase()}…</div>
        ) : sinFila ? (
          <p className="rounded-3xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-[13px] text-slate-500">No figura en el rol de {MESES[mes - 1]?.toLowerCase()} {anio}.</p>
        ) : (
          <VistaMiRol compacto emp={emp} turnosEmp={turnosEmp} anio={anio} mes={mes}
            celdasModificadas={hoja === hojaInicial ? celdasModificadas : null} diasExo={diasExo}
            saldo={(
              <Diferido fallback={null}>
                <TarjetaMiSaldo anio={anio} usuario={emp} incrustada ajena />
              </Diferido>
            )} />
        )}

        <h3 className="px-1 pt-1 text-[11px] font-bold uppercase tracking-wide text-slate-400">Resumen {anio}</h3>

        <Bloque icono={ShieldAlert} titulo="Exoneraciones de esfuerzo físico">
          {exosAnio.length === 0 ? <p className="text-[12px] text-slate-400">Sin exoneraciones en el año.</p> : (
            <ul className="space-y-1">
              {exosAnio.map(e => (
                <li key={e.id} className="text-[12px] text-slate-600">
                  <span className="font-semibold text-slate-800">{fechaCorta(e.desde)} al {fechaCorta(e.hasta)}</span> · {e.dias} días
                  {e.cie10 ? ` · CIE-10 ${e.cie10.split('|').map(t => t.split(' - ')[0].trim()).join(', ')}` : ''}
                  {e.medico ? ` · Dr(a). ${e.medico}` : ''}
                  {e.vigente && <span className="ml-1 rounded bg-amber-50 px-1 text-[10px] font-bold text-amber-700">VIGENTE</span>}
                </li>
              ))}
            </ul>
          )}
        </Bloque>

        <Bloque icono={Repeat} titulo="Cambios de turno">
          {cambios.cargando ? <span className="block h-3 w-40 animate-pulse rounded bg-slate-100" />
            : cambios.error ? <p className="text-[12px] text-slate-400">No se pudo consultar.</p>
              : !pc || !pc.total ? <p className="text-[12px] text-slate-400">Sin cambios de turno en el año.</p> : (
                <>
                  <p className="text-[12px] text-slate-600">
                    <span className="text-[15px] font-extrabold text-slate-900">{pc.total}</span> cambio(s) · {pc.total_dias} día(s):
                    {' '}{pc.solicitudes} por solicitud, {pc.oficios} por oficio, {pc.directos} directo(s)
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {[...(pc.detalle || [])].reverse().slice(0, 5).map((d, i) => (
                      <li key={i} className="truncate text-[11px] text-slate-500" title={d.referencia}>
                        <span className="font-semibold text-slate-700">{d.hoja || d.fecha}</span> · días {(d.dias || []).join(', ')} · {d.referencia}
                      </li>
                    ))}
                  </ul>
                </>
              )}
        </Bloque>

        <p className="px-1 text-center text-[11px] text-slate-400">
          Vista de consulta con su propia sesión · {nombreHoja(mes, anio)}
        </p>
      </div>
    </ModalBase>
  );
};

export default FichaPersona;
