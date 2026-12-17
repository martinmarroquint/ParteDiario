// src/components/ocr/CalculadoraTurnos.jsx
// Calculadora de turnos del mes con vacaciones (boton flotante).
//
//   turnos a cumplir = (dias del mes - dias de vacaciones) x turnos del mes / dias del mes
//
// Ej.: (30 - 5) x 25 / 30 = 20.83 -> 21; 20.4 -> 20 (desde .5 se redondea hacia arriba).
// Los tres datos se ingresan a mano; los valores iniciales son solo sugerencia.
import React, { useEffect, useRef, useState } from 'react';
import { Calculator, X, RotateCcw } from 'lucide-react';
import { COLOR_PRIMARIO } from './constantes';

/** Resultado exacto y redondeado desde .5 hacia arriba (null si los datos no sirven). */
export const calcularTurnos = (diasMes, turnosMes, vacaciones) => {
  const d = Number(diasMes);
  const t = Number(turnosMes);
  const v = Number(vacaciones);
  if (![d, t, v].every(Number.isFinite) || d <= 0 || t < 0 || v < 0 || v > d) return null;
  const exacto = ((d - v) * t) / d;
  // Redondeo normal: desde .5 sube, por debajo baja (20.4 -> 20, 20.5 -> 21).
  // Se recorta a 9 decimales antes: un 20.4999999999 de coma flotante
  // (que en realidad es 20.5) debe subir.
  const limpio = Math.round(exacto * 1e9) / 1e9;
  return { exacto, redondeado: Math.floor(limpio + 0.5) };
};

const Campo = ({ id, label, ayuda, value, onChange, max }) => (
  <label htmlFor={id} className="block">
    <span className="block text-[12px] font-bold text-slate-600">{label}</span>
    <input
      id={id}
      type="number"
      inputMode="decimal"
      min="0"
      max={max}
      step="1"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onFocus={(e) => e.target.select()}
      className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-[16px] font-semibold tabular-nums text-slate-800 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200"
    />
    {ayuda && <span className="mt-0.5 block text-[11px] text-slate-400">{ayuda}</span>}
  </label>
);

/**
 * claseBoton / clasePanel: posicion del boton flotante y del panel.
 * Modo controlado (p. ej. desde un menu): pasar `abierta` y `onCerrar`; asi
 * no se muestra el boton flotante.
 */
const CalculadoraTurnos = ({
  diasMesSugerido = 30, turnosSugeridos = 25,
  claseBoton = 'bottom-6 right-6', clasePanel = 'bottom-24 sm:right-6',
  abierta: abiertaControlada, onCerrar,
}) => {
  const controlada = abiertaControlada !== undefined;
  const [abiertaLocal, setAbiertaLocal] = useState(false);
  const abierta = controlada ? abiertaControlada : abiertaLocal;
  const setAbierta = (v) => {
    const nuevo = typeof v === 'function' ? v(abierta) : v;
    if (controlada) { if (!nuevo) onCerrar?.(); } else setAbiertaLocal(nuevo);
  };
  const [diasMes, setDiasMes] = useState(String(diasMesSugerido));
  const [turnos, setTurnos] = useState(String(turnosSugeridos));
  const [vacaciones, setVacaciones] = useState('0');
  const panelRef = useRef(null);

  // Al abrir: dias del mes que se esta viendo (se pueden cambiar a mano).
  useEffect(() => { if (abierta) setDiasMes(String(diasMesSugerido)); }, [abierta, diasMesSugerido]);

  // Referencia siempre actual para cerrar con Escape sin reiniciar el efecto.
  const cerrarRef = useRef(null);
  cerrarRef.current = () => setAbierta(false);

  useEffect(() => {
    if (!abierta) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') cerrarRef.current(); };
    window.addEventListener('keydown', onKey);
    panelRef.current?.querySelector('input')?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [abierta]);

  const r = calcularTurnos(diasMes, turnos, vacaciones);
  const invalido = r === null;

  return (
    <>
      {!controlada && <button
        type="button"
        onClick={() => setAbierta(a => !a)}
        aria-expanded={abierta}
        aria-label="Calculadora de turnos: cuántos turnos le tocan a alguien con vacaciones"
        className={`group fixed z-[240] ${claseBoton} grid h-12 w-12 place-items-center rounded-full text-white shadow-lg transition hover:brightness-110 active:scale-95 print:hidden`}
        style={{ backgroundColor: COLOR_PRIMARIO }}
      >
        {abierta ? <X className="h-5 w-5" /> : <Calculator className="h-5 w-5" />}
        {/* Tooltip al pasar el mouse (o enfocar con teclado) */}
        {!abierta && (
          <span role="tooltip"
            className="pointer-events-none absolute bottom-1/2 right-full mr-3 w-60 translate-y-1/2 rounded-xl bg-slate-900 px-3 py-2 text-left text-[12px] font-normal leading-snug text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100">
            <span className="block font-bold">Calculadora de turnos</span>
            Calcula cuántos turnos debe cumplir una persona en el mes si tiene días de vacaciones.
          </span>
        )}
      </button>}

      {abierta && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Calculadora de turnos"
          className={`fixed inset-x-3 ${clasePanel} z-[240] mx-auto max-w-sm rounded-2xl border border-slate-200 bg-white p-4 shadow-xl sm:inset-x-auto sm:mx-0 sm:w-[340px] print:hidden`}
        >
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-[14px] font-bold text-slate-800">
              <Calculator className="h-4 w-4 text-slate-400" aria-hidden="true" /> Turnos del mes con vacaciones
            </h3>
            <div className="flex items-center">
              <button type="button" onClick={() => { setDiasMes(String(diasMesSugerido)); setTurnos(String(turnosSugeridos)); setVacaciones('0'); }}
                aria-label="Restablecer" title="Restablecer"
                className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600">
                <RotateCcw className="h-4 w-4" />
              </button>
              {controlada && (
                <button type="button" onClick={() => setAbierta(false)} aria-label="Cerrar"
                  className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          <p className="mb-3 rounded-xl bg-sky-50 px-3 py-2 text-[12px] leading-snug text-sky-900">
            <strong>¿Para qué sirve?</strong> Si alguien sale de vacaciones parte del mes, no le corresponden
            todos los turnos. Escriba los datos y verá cuántos turnos <strong>debe cumplir</strong> en proporción
            a los días que trabaja.
          </p>

          <div className="grid grid-cols-3 gap-2">
            <Campo id="calc-dias" label="Días del mes" ayuda="Ej.: 30 o 31" value={diasMes} onChange={setDiasMes} max={31} />
            <Campo id="calc-turnos" label="Turnos del mes" ayuda="Lo normal sin vacaciones" value={turnos} onChange={setTurnos} />
            <Campo id="calc-vac" label="Vacaciones" ayuda="Días de vacaciones" value={vacaciones} onChange={setVacaciones} max={diasMes} />
          </div>

          <div className="mt-3 rounded-xl bg-slate-50 px-3 py-3 text-center" aria-live="polite">
            {invalido ? (
              <p className="text-[13px] font-semibold text-red-600">
                Revise los datos: las vacaciones no pueden ser más que los días del mes.
              </p>
            ) : (
              <>
                <p className="text-[12px] text-slate-500">Debe cumplir</p>
                <p className="text-[34px] font-extrabold leading-none tabular-nums text-slate-900">{r.redondeado}</p>
                <p className="mt-0.5 text-[12px] text-slate-500">{r.redondeado === 1 ? 'turno' : 'turnos'}</p>
              </>
            )}
          </div>

          {!invalido && (
            <p className="mt-2 text-center text-[11px] tabular-nums text-slate-400">
              ({diasMes} − {vacaciones}) × {turnos} ÷ {diasMes} = {r.exacto.toLocaleString('es-PE', { maximumFractionDigits: 2 })} → {r.redondeado} (desde ,5 se redondea hacia arriba)
            </p>
          )}
          {!invalido && Number(vacaciones) > 0 && (
            <p className="mt-1 text-center text-[12px] text-slate-500">
              Trabaja {Number(diasMes) - Number(vacaciones)} de {diasMes} días, así que le tocan {r.redondeado} de {turnos} turnos.
            </p>
          )}
        </div>
      )}
    </>
  );
};

export default CalculadoraTurnos;
