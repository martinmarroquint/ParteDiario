// src/components/ocr/PanelMetricas.jsx
// PANEL DE METRICAS (solo administrador): descansos medicos, exoneraciones,
// cambios de turno, medicos, especialidades, diagnosticos y personal del anio.
// Lo calcula el backend (GET /metricas) con las mismas reglas de los reportes.
//
// Graficos en HTML/CSS (sin librerias): barras finas con extremo redondeado,
// rejilla tenue, tooltip al pasar el mouse o con el teclado, y en cada grafico
// "Ver tabla" para leer los numeros exactos. Paleta validada (CVD) para 3 series.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3, RefreshCw, AlertTriangle, Stethoscope, ShieldAlert, Repeat, Users, Table2, Lightbulb,
  CheckCircle2, XCircle, Clock, Ban, Hourglass, TrendingUp, TrendingDown, CalendarDays, Flag,
} from 'lucide-react';
import ModalBase from '../ui/ModalBase';
import { apiClient } from './services/apiClient';
import { ahoraLima } from '../../utils/fechaLima';

const MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// Paleta categorica validada (orden fijo; el aqua < 3:1 se compensa con la vista de tabla).
const SERIE = ['#2a78d6', '#eb6834', '#1baf7a'];
// Estados: colores reservados, siempre con icono + texto.
const ESTADO = {
  APROBADO: { label: 'Aprobadas', color: '#0ca30c', Icono: CheckCircle2 },
  DESAPROBADO: { label: 'Denegadas', color: '#d03b3b', Icono: XCircle },
  VENCIDA: { label: 'Vencidas sin decidir', color: '#ec835a', Icono: Hourglass },
  CANCELADO: { label: 'Canceladas', color: '#898781', Icono: Ban },
  PENDIENTE: { label: 'En curso', color: '#fab219', Icono: Clock },
};

const fmt = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('es-PE'));
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);

/** Techo del eje con 4 tramos de paso entero y "redondo" (1, 2, 5 x 10^n):
 *  se cuentan personas y dias, asi que nunca marcas como 2.5 o 7.5. */
const techo = (max) => {
  const bruto = Math.max(1, Math.ceil(max / 4));
  const p = 10 ** Math.floor(Math.log10(bruto));
  const paso = [1, 2, 3, 5, 10].find(x => x * p >= bruto) * p;
  return paso * 4;
};
const veces = (n) => `${fmt(n)} ${n === 1 ? 'vez' : 'veces'}`;

// Fraccion de descansos del rol que tienen constancia (medico, especialidad, CIE-10).
const COBERTURA_MIN = 0.5;
const cobertura = (d) => (d?.constancias_dm != null && d.kpis?.descansos ? d.constancias_dm / d.kpis.descansos : 1);
const AvisoCobertura = ({ datos }) => (cobertura(datos) < COBERTURA_MIN ? (
  <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
    <span>Datos incompletos: solo {fmt(datos.constancias_dm)} de {fmt(datos.kpis.descansos)} descansos médicos ({pct(datos.constancias_dm, datos.kpis.descansos)}%) tienen médico y diagnóstico registrados en el panel. Lo que sigue describe esos registros, no el año. Cuenta registros: un mismo caso registrado 3 veces cuenta 3.</span>
  </p>
) : null);

const RANGOS_DURACION =[[1, 2], [3, 5], [6, 10], [11, 30], [31, Infinity]];
const claveTexto = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

/**
 * Los descansos del ROL (celdas DESCANSO MEDICO, /descansos/reporte-anual)
 * reemplazan a los de la hoja DESCANSOS_MEDICOS: esa hoja solo tiene las
 * constancias registradas desde el panel (empezo en agosto 2026), el rol tiene
 * todos. Medicos, especialidades y CIE-10 solo existen en la constancia.
 */
/** Un cambio de turno es una SOLICITUD APROBADA. Los oficios y las ediciones
 *  directas del administrador se informan aparte, no se cuentan como cambio. */
export const soloSolicitudes = (datos) => {
  const por_mes = datos.por_mes.map(m => ({ ...m, cambios: m.cambios_solicitud || 0 }));
  return {
    ...datos, por_mes,
    kpis: { ...datos.kpis, cambios: por_mes.reduce((a, m) => a + m.cambios, 0) },
    ajustes: {
      oficio: por_mes.reduce((a, m) => a + (m.cambios_oficio || 0), 0),
      directo: por_mes.reduce((a, m) => a + (m.cambios_directo || 0), 0),
    },
  };
};

export const conDescansosDelRol = (datos, rep, hoyISO = '') => {
  const personas = rep?.personas || [];
  // TODO SE CUENTA EN DIAS: cada dia marcado DESCANSO MEDICO en el rol es un dia.
  // Mapa de calor por PERSONA y mes: una celda nunca pasa de los dias del mes.
  const calor = personas.map(p => {
    const tramos = {};
    (p.detalle || []).forEach(e => {
      for (let m = Number(e.inicio.slice(5, 7)); m <= Number(e.fin.slice(5, 7)); m += 1) {
        const ini = m === Number(e.inicio.slice(5, 7)) ? e.inicio : `${e.inicio.slice(0, 4)}-${String(m).padStart(2, '0')}-01`;
        const ult = `${e.fin.slice(0, 4)}-${String(m).padStart(2, '0')}-${String(new Date(Number(e.fin.slice(0, 4)), m, 0).getDate()).padStart(2, '0')}`;
        (tramos[m] = tramos[m] || []).push([ini, e.fin < ult ? e.fin : ult]);
      }
    });
    return { nombre: p.nombre, grado: p.grado, area: p.area, meses: p.por_mes || {}, total: p.dias, tramos };
  });
  // Mapa por AREA y mes: suma los dias de todas las personas del area (puede pasar
  // de 31). `quienes` guarda que personas forman cada numero.
  const calorAreas = new Map();
  personas.forEach(p => {
    const k = claveTexto(p.area) || 'SIN AREA';
    const fila = calorAreas.get(k) || { area: p.area || 'Sin área', meses: {}, quienes: {}, total: 0, personas: 0 };
    fila.personas += 1;
    Object.entries(p.por_mes || {}).forEach(([m, d]) => {
      fila.meses[m] = (fila.meses[m] || 0) + d; fila.total += d;
      (fila.quienes[m] = fila.quienes[m] || []).push({ nombre: p.nombre, dias: d });
    });
    calorAreas.set(k, fila);
  });
  // Dias de DM por dia de la semana (0 = lunes): se recorre cada dia de cada descanso.
  const diasSemana = [0, 0, 0, 0, 0, 0, 0];
  personas.forEach(p => (p.detalle || []).forEach(e => {
    for (let t = Date.parse(e.inicio); t <= Date.parse(e.fin); t += 864e5) diasSemana[(new Date(t).getUTCDay() + 6) % 7] += 1;
  }));
  const enDescansoHoy = hoyISO ? personas.flatMap(p => (p.detalle || [])
    .filter(e => e.inicio <= hoyISO && hoyISO <= e.fin)
    .map(e => ({ nombre: p.nombre, grado: p.grado, area: p.area, inicio: e.inicio, fin: e.fin, dias: e.dias }))) : [];
  const eps = personas.flatMap(p => (p.detalle || []).map(e => ({ ...e, p, mes: Number(e.inicio.slice(5, 7)) })));
  const constancias = datos.kpis.descansos;
  // Descansos: cuentan en el mes en que EMPIEZAN (no se cuenta dos veces uno que cruza de mes).
  // Dias y personas: los dias que CAEN en cada mes (asi cuadran con el mapa de calor).
  const por_mes = datos.por_mes.map(m => {
    const del = eps.filter(e => e.mes === m.mes);
    const conDias = personas.filter(p => p.por_mes?.[m.mes]);
    return {
      ...m, descansos: del.length,
      dias_descanso: conDias.reduce((a, p) => a + p.por_mes[m.mes], 0), personas_descanso: conDias.length,
    };
  });
  const dias = eps.reduce((a, e) => a + e.dias, 0);
  const pico = dias ? por_mes.reduce((a, m) => (m.dias_descanso > a.dias_descanso ? m : a)) : null;

  const areas = new Map(datos.areas.map(a => [claveTexto(a.area), { ...a, descansos: 0, dias_descanso: 0, personas_descanso: 0 }]));
  personas.forEach(p => {
    const k = claveTexto(p.area) || 'SIN AREA';
    const a = areas.get(k) || { area: p.area || 'Sin área', exoneraciones: 0, dias_exoneracion: 0, cambios: 0, descansos: 0, dias_descanso: 0, personas_descanso: 0 };
    a.descansos += p.episodios; a.dias_descanso += p.dias; a.personas_descanso += 1;
    areas.set(k, a);
  });

  const gente = new Map(datos.personal.map(p => [claveTexto(p.nombre), { ...p, descansos: 0, dias_descanso: 0 }]));
  personas.forEach(p => {
    const k = claveTexto(p.nombre);
    const g = gente.get(k) || { nombre: p.nombre, grado: p.grado, area: p.area, exoneraciones: 0, dias_exoneracion: 0, cambios: 0 };
    // El area y el grado del ROL mandan (la constancia puede tener un area antigua).
    gente.set(k, { ...g, grado: p.grado || g.grado, area: p.area || g.area, descansos: p.episodios, dias_descanso: p.dias });
  });

  return {
    ...datos,
    constancias_dm: constancias,
    meses_rol: rep?.meses_leidos || [],
    calor_personas: calor.sort((a, b) => b.total - a.total),
    calor_areas: [...calorAreas.values()].sort((a, b) => b.total - a.total),
    en_descanso_hoy: enDescansoHoy.sort((a, b) => a.fin.localeCompare(b.fin)),
    a_revisar: personas.filter(p => p.revisar).map(p => ({ nombre: p.nombre, grado: p.grado, area: p.area, dias: p.dias, episodios: p.episodios, cortos: p.cortos, promedio: p.promedio })),
    kpis: {
      ...datos.kpis,
      descansos: eps.length, personas_descanso: personas.length, dias_descanso: dias,
      promedio_dias_descanso: eps.length ? Math.round((10 * dias) / eps.length) / 10 : 0,
      promedio_dias_persona: personas.length ? Math.round((10 * dias) / personas.length) / 10 : 0,
      mes_pico_descansos: pico?.mes || null,
    },
    por_mes,
    por_dia_semana: datos.por_dia_semana.map((d, i) => ({ ...d, descansos: eps.filter(e => e.dia_semana_inicio === i).length, dias: diasSemana.at(i) })),
    duraciones: datos.duraciones.map((d, i) => ({ ...d, descansos: eps.filter(e => e.dias >= RANGOS_DURACION[i][0] && e.dias <= RANGOS_DURACION[i][1]).length })),
    areas: [...areas.values()].sort((a, b) => b.dias_descanso - a.dias_descanso || b.exoneraciones - a.exoneraciones || b.cambios - a.cambios),
    personal: [...gente.values()].filter(p => p.descansos || p.exoneraciones)
      .sort((a, b) => b.dias_descanso - a.dias_descanso || b.descansos - a.descansos || b.exoneraciones - a.exoneraciones).slice(0, 15),
  };
};

/* ============================================================
   PIEZAS
   ============================================================ */
const Indicador = ({ icono: Icono, etiqueta, valor, detalle, tono = 'slate' }) => (
  <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
    <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
      {Icono && <Icono className={`h-3.5 w-3.5 ${tono === 'ambar' ? 'text-amber-600' : 'text-slate-400'}`} />}{etiqueta}
    </p>
    <p className="mt-1 text-[26px] font-extrabold leading-none text-slate-900">{valor}</p>
    {detalle && <p className="mt-1 text-[12px] text-slate-500">{detalle}</p>}
  </div>
);

/** Tarjeta de grafico con titulo, subtitulo, leyenda y el cambio a tabla. */
const Grafico = ({ titulo, subtitulo, leyenda, acciones, tabla, children }) => {
  const [verTabla, setVerTabla] = useState(false);
  return (
    <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4">
      <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[14px] font-bold text-slate-900">{titulo}</h3>
          {subtitulo && <p className="text-[12px] text-slate-500">{subtitulo}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {acciones}
          {tabla && (
            <button type="button" onClick={() => setVerTabla(v => !v)} aria-pressed={verTabla}
              className="flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[12px] font-semibold text-slate-600 hover:bg-slate-50">
              <Table2 className="h-3.5 w-3.5" /> {verTabla ? 'Ver gráfico' : 'Ver tabla'}
            </button>
          )}
        </div>
      </header>
      {leyenda && !verTabla && (
        <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1">
          {leyenda.map(l => (
            <li key={l.nombre} className="flex items-center gap-1.5 text-[12px] text-slate-600">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: l.color }} aria-hidden="true" />{l.nombre}
            </li>
          ))}
        </ul>
      )}
      {verTabla ? tabla : children}
    </section>
  );
};

/** En el telefono, una tabla de 4+ columnas se lee como tarjetas: la primera columna
 *  es el titulo (y la segunda, si es texto, el subtitulo); el resto, pares dato-valor. */
const TablaTarjetas = ({ columnas, filas, izq }) => {
  const sub = izq.includes(1);
  const datosDe = (f) => f.map((v, j) => [columnas.at(j), v, j]).filter(([, , j]) => j > (sub ? 1 : 0));
  return (
    <ul className="max-h-[28rem] space-y-2 overflow-auto sm:hidden">
      {filas.map((f, i) => (
        <li key={i} className="rounded-xl border border-slate-100 bg-white px-3 py-2.5">
          <p className="text-[13px] font-semibold leading-snug text-slate-900">{f.at(0)}</p>
          {sub && <p className="text-[11.5px] leading-snug text-slate-500">{f.at(1)}</p>}
          <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 min-[400px]:grid-cols-3">
            {datosDe(f).map(([c, v, j]) => (
              <div key={j} className="min-w-0">
                <dt className="truncate text-[10.5px] uppercase tracking-wide text-slate-400">{c}</dt>
                <dd className="text-[13px] font-semibold tabular-nums text-slate-800">{v}</dd>
              </div>
            ))}
          </dl>
        </li>
      ))}
    </ul>
  );
};

const Tabla = ({ columnas, filas, izq = [0] }) => (
  <>
  {columnas.length > 3 && <TablaTarjetas columnas={columnas} filas={filas} izq={izq} />}
  <div className={`max-h-80 overflow-auto rounded-xl border border-slate-100 ${columnas.length > 3 ? 'hidden sm:block' : ''}`}>
    <table className="w-full text-[12px]">
      <thead className="sticky top-0 bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500">
        <tr>{columnas.map((c, i) => <th key={i} className={`px-3 py-2 font-bold ${izq.includes(i) ? '' : 'text-right'}`}>{c}</th>)}</tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {filas.map((f, i) => (
          <tr key={i}>{f.map((v, j) => <td key={j} className={`px-3 py-1.5 ${izq.includes(j) ? 'text-slate-800' : 'text-right tabular-nums text-slate-700'}`}>{v}</td>)}</tr>
        ))}
      </tbody>
    </table>
  </div>
  </>
);

/** Segmentado para elegir la medida (registros / personas / dias). */
const Medida = ({ opciones, valor, onChange }) => (
  <div className="flex rounded-lg border border-slate-200 p-0.5" role="group" aria-label="Medida">
    {opciones.map(o => (
      <button key={o.k} type="button" aria-pressed={valor === o.k} onClick={() => onChange(o.k)}
        className={`h-7 rounded-md px-2.5 text-[12px] font-semibold ${valor === o.k ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>
        {o.label}
      </button>
    ))}
  </div>
);

/**
 * Columnas verticales (una serie o apiladas). datos: [{etiqueta, titulo, valores: {clave: n}}]
 * series: [{clave, nombre, color}]. Tooltip con hover y foco de teclado.
 */
const Columnas = ({ datos, series, alto = 200, unidad = '' }) => {
  const [activo, setActivo] = useState(null);
  const total = (d) => series.reduce((a, s) => a + (d.valores[s.clave] || 0), 0);
  const max = techo(Math.max(0, ...datos.map(total)));
  const marcas = [0, 0.25, 0.5, 0.75, 1].map(f => max * f);
  const tope = Math.max(0, ...datos.map(total));
  return (
    <div className="relative pt-3">
      <div className="flex">
        {/* Eje Y */}
        <div className="relative w-9 flex-shrink-0" style={{ height: alto }} aria-hidden="true">
          {marcas.map(m => (
            <span key={m} className="absolute right-2 -translate-y-1/2 text-[10px] tabular-nums text-slate-400" style={{ bottom: `${(m / max) * 100}%` }}>{fmt(m)}</span>
          ))}
        </div>
        <div className="relative flex-1" style={{ height: alto }}>
          {marcas.map(m => (
            <span key={m} className={`absolute inset-x-0 h-px ${m === 0 ? 'bg-slate-300' : 'bg-slate-100'}`} style={{ bottom: `${(m / max) * 100}%` }} aria-hidden="true" />
          ))}
          <div className="absolute inset-0 flex items-end">
            {datos.map((d, i) => {
              const t = total(d);
              return (
                <button key={d.etiqueta} type="button"
                  onMouseEnter={() => setActivo(i)} onMouseLeave={() => setActivo(null)}
                  onFocus={() => setActivo(i)} onBlur={() => setActivo(null)}
                  aria-label={`${d.titulo || d.etiqueta}: ${series.map(s => `${s.nombre} ${fmt(d.valores[s.clave] || 0)}`).join(', ')}`}
                  className={`relative flex h-full flex-1 flex-col items-center justify-end rounded-md outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${activo === i ? 'bg-slate-50' : ''}`}>
                  {/* Valor en el maximo (todos si empatan). Posicion absoluta: dentro del
                      flujo le quitaba alto a su barra y el maximo se veia mas bajo que otro igual. */}
                  {t === tope && t > 0 && (
                    <span className="absolute text-[11px] font-bold tabular-nums text-slate-700" style={{ bottom: `calc(${(t / max) * 100}% + 4px)` }}>{fmt(t)}</span>
                  )}
                  <span className="flex w-full max-w-[24px] flex-col-reverse gap-[2px]" style={{ height: `${(t / max) * 100}%` }}>
                    {series.map((s, si) => {
                      const v = d.valores[s.clave] || 0;
                      if (!v) return null;
                      const ultimo = series.slice(si + 1).every(x => !(d.valores[x.clave] || 0));
                      return <span key={s.clave} className={ultimo ? 'rounded-t-[4px]' : ''} style={{ flexGrow: v, flexBasis: 0, backgroundColor: s.color, minHeight: 2 }} />;
                    })}
                  </span>
                </button>
              );
            })}
          </div>
          {activo !== null && (() => {
            const d = datos[activo];
            const izquierda = ((activo + 0.5) / datos.length) * 100;
            return (
              <div role="tooltip" className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] text-white shadow-lg"
                style={{ left: `${Math.min(Math.max(izquierda, 12), 88)}%`, top: 0 }}>
                <p className="font-bold">{d.titulo || d.etiqueta}</p>
                {series.map(s => (
                  <p key={s.clave} className="flex items-center gap-1.5 whitespace-nowrap">
                    <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: s.color }} />{s.nombre}: <b className="tabular-nums">{fmt(d.valores[s.clave] || 0)}</b>{unidad}
                  </p>
                ))}
                {series.length > 1 && <p className="mt-0.5 border-t border-white/20 pt-0.5">Total: <b>{fmt(total(d))}</b></p>}
              </div>
            );
          })()}
        </div>
      </div>
      <div className="ml-9 flex">
        {datos.map(d => <span key={d.etiqueta} className="flex-1 truncate pt-1 text-center text-[10px] text-slate-500">{d.etiqueta}</span>)}
      </div>
    </div>
  );
};

/** Barras horizontales ordenadas. filas: [{nombre, detalle, valores}], series como en Columnas. */
const Barras = ({ filas, series, vacio = 'Sin datos en el año' }) => {
  const [activo, setActivo] = useState(null);
  if (!filas.length) return <p className="py-8 text-center text-[13px] text-slate-400">{vacio}</p>;
  const total = (f) => series.reduce((a, s) => a + (f.valores[s.clave] || 0), 0);
  const max = Math.max(1, ...filas.map(total));
  return (
    <ul className="space-y-2">
      {filas.map((f, i) => {
        const t = total(f);
        return (
          <li key={`${f.nombre}-${i}`} className="relative"
            onMouseEnter={() => setActivo(i)} onMouseLeave={() => setActivo(null)}>
            <div className="flex items-baseline justify-between gap-2">
              <p className="min-w-0 truncate text-[12px] text-slate-700" title={f.nombre}>
                <span className="font-semibold text-slate-900">{f.nombre}</span>{f.detalle && <span className="text-slate-400"> · {f.detalle}</span>}
              </p>
              <span className="flex-shrink-0 text-[12px] font-bold tabular-nums text-slate-800">{fmt(t)}</span>
            </div>
            <div className="mt-1 flex h-2.5 gap-[2px] overflow-visible" tabIndex={0} onFocus={() => setActivo(i)} onBlur={() => setActivo(null)}
              aria-label={`${f.nombre}: ${series.map(s => `${s.nombre} ${fmt(f.valores[s.clave] || 0)}`).join(', ')}`}>
              {series.map((s, si) => {
                const v = f.valores[s.clave] || 0;
                if (!v) return null;
                const ultimo = series.slice(si + 1).every(x => !(f.valores[x.clave] || 0));
                return <span key={s.clave} className={ultimo ? 'rounded-r-[4px]' : ''} style={{ width: `${(v / max) * 100}%`, backgroundColor: s.color }} />;
              })}
            </div>
            {activo === i && series.length > 1 && (
              <div role="tooltip" className="pointer-events-none absolute right-0 top-full z-10 mt-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] text-white shadow-lg">
                {series.map(s => (
                  <p key={s.clave} className="flex items-center gap-1.5 whitespace-nowrap">
                    <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: s.color }} />{s.nombre}: <b>{fmt(f.valores[s.clave] || 0)}</b>
                  </p>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
};

/** Variacion contra el mes anterior. Subir es MALO para descansos/exoneraciones:
 *  el color dice si es bueno o malo, la flecha y el signo dicen la direccion. */
const Variacion = ({ actual, previo, mesPrevio, subirEsMalo = true }) => {
  if (previo === undefined || previo === null || mesPrevio === null) return null;
  const d = actual - previo;
  if (!d) return <span className="text-[12px] font-semibold text-slate-500">= igual que {MESES_CORTOS[mesPrevio - 1].toLowerCase()}</span>;
  const malo = subirEsMalo ? d > 0 : d < 0;
  const Icono = d > 0 ? TrendingUp : TrendingDown;
  return (
    <span className={`inline-flex items-center gap-1 text-[12px] font-semibold ${malo ? 'text-[#d03b3b]' : 'text-[#006300]'}`}>
      <Icono className="h-3.5 w-3.5" aria-hidden="true" />{d > 0 ? '+' : '−'}{fmt(Math.abs(d))}
      <span className="font-normal text-slate-500">vs {MESES_CORTOS[mesPrevio - 1].toLowerCase()}</span>
    </span>
  );
};

/** Mini tendencia mensual: gris de fondo, el mes de referencia en azul. */
const Tendencia = ({ serie, mesRef, etiqueta }) => {
  const puntos = serie.filter(p => p.mes <= mesRef);
  if (puntos.length < 2) return null;
  const max = Math.max(1, ...puntos.map(p => p.v));
  const W = 120, H = 32, x = (i) => (i / (puntos.length - 1)) * (W - 6) + 3, y = (v) => H - 4 - (v / max) * (H - 8);
  const ult = puntos.length - 1;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="hidden h-8 w-[120px] flex-shrink-0 sm:block" role="img"
      aria-label={`${etiqueta}: ${puntos.map(p => `${MESES_CORTOS[p.mes - 1]} ${p.v}`).join(', ')}`}>
      <title>{puntos.map(p => `${MESES_CORTOS[p.mes - 1]}: ${fmt(p.v)}`).join(' · ')}</title>
      <polyline fill="none" stroke="#c3c2b7" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"
        points={puntos.map((p, i) => `${x(i)},${y(p.v)}`).join(' ')} />
      <circle cx={x(ult)} cy={y(puntos[ult].v)} r="4" fill="#2a78d6" stroke="#fff" strokeWidth="2" />
    </svg>
  );
};

/** Tarjeta de indicador del resumen: etiqueta, valor del mes, variacion y tendencia. */
const Tarjeta = ({ icono: Icono, etiqueta, valor, unidad, variacion, tendencia, pie }) => (
  <div className="flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4">
    <p className="flex items-center gap-1.5 text-[12px] font-semibold text-slate-500">
      <Icono className="h-4 w-4 text-slate-400" aria-hidden="true" />{etiqueta}
    </p>
    <div className="mt-2 flex items-end justify-between gap-2">
      <p className="text-[26px] sm:text-[30px] font-bold leading-none text-slate-900">{valor}{unidad && <span className="ml-1 text-[13px] font-semibold text-slate-400">{unidad}</span>}</p>
      {tendencia}
    </div>
    <div className="mt-2 min-h-[18px]">{variacion}</div>
    {pie && <p className="mt-1 border-t border-slate-100 pt-2 text-[11.5px] text-slate-500">{pie}</p>}
  </div>
);

// Escala secuencial (azul, claro -> oscuro) para el mapa de calor; 0 = gris neutro.
const PASOS_CALOR = ['#cde2fb', '#9ec5f4', '#6da7ec', '#3987e5', '#256abf', '#184f95', '#0d366b'];
const colorCalor = (v, max) => (v ? PASOS_CALOR[Math.min(PASOS_CALOR.length - 1, Math.floor((v / max) * PASOS_CALOR.length))] : '#f0efec');
const tintaCalor = (v, max) => (v && v / max >= 3 / 7 ? '#ffffff' : '#0b0b0b');

const diasDelMes = (anio, m) => new Date(anio, m, 0).getDate();

/** Mapa de calor en el TELEFONO: cada fila en dos lineas (nombre y total arriba, los
 *  meses abajo a todo el ancho). Asi se ven todos los meses sin deslizar de lado. */
const CalorMovil = ({ filas, meses, max, activo, elegir, nombre, sub, celda }) => {
  const cols = { gridTemplateColumns: `repeat(${meses.length}, minmax(0, 1fr))` };
  return (
    <div className="sm:hidden">
      <div className="sticky top-0 z-10 grid gap-[3px] bg-white pb-1" style={cols} aria-hidden="true">
        {meses.map(m => <span key={m} className="text-center text-[10.5px] font-semibold text-slate-500">{MESES_CORTOS[m - 1]}</span>)}
      </div>
      <ul className="space-y-2.5">
        {filas.map((f, i) => (
          <li key={`${nombre(f)}-${i}`}>
            <div className="flex items-baseline justify-between gap-2">
              <p className="min-w-0 truncate text-[12.5px] font-semibold text-slate-800">{nombre(f)}</p>
              <p className="flex-shrink-0 text-[12px] font-bold tabular-nums text-slate-900">{fmt(f.total)} <span className="font-normal text-slate-400">días</span></p>
            </div>
            <p className="truncate text-[10.5px] text-slate-400">{sub(f)}</p>
            <div className="mt-1 grid gap-[3px]" style={cols}>
              {meses.map(m => {
                const sel = elegir(f, i, m);
                return (
                  <button key={m} type="button" onClick={() => elegir(f, i, m, true)} aria-label={sel.etiqueta}
                    className={`h-9 rounded-[4px] text-center text-[11px] tabular-nums outline-none ${activo?.k === sel.k ? 'ring-2 ring-slate-900' : ''}`}
                    style={{ backgroundColor: colorCalor(sel.v, max), color: tintaCalor(sel.v, max) }}>
                    {celda(f, m, sel)}
                  </button>
                );
              })}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
};

/** Personas (filas) x meses (columnas): DIAS de descanso medico de esa persona en
 *  ese mes. Una celda nunca pasa de los dias del mes. Color: tonos de azul relativos al
 *  valor mas alto de la tabla (asi se distinguen bien los niveles). */
const MapaCalor = ({ filas, meses, anio }) => {
  const [activo, setActivo] = useState(null);
  const max = Math.max(1, ...filas.flatMap(f => meses.map(m => f.meses[m] || 0)));
  if (!filas.length) return <p className="py-8 text-center text-[13px] text-slate-400">Sin descansos en el año</p>;
  const elegir = (f, i, m, aplicar) => {
    const v = f.meses[m] || 0, tope = diasDelMes(anio, m);
    const sel = { k: `${i}-${m}`, f, m, v, tope, etiqueta: `${f.nombre}, ${MESES_LARGOS[m - 1]}: ${v} de ${tope} días en descanso médico` };
    if (aplicar) setActivo(sel);
    return sel;
  };
  return (
    <div className="relative">
      <CalorMovil filas={filas} meses={meses} max={max} activo={activo} elegir={elegir}
        nombre={f => f.nombre} sub={f => f.area || 'Sin área'} celda={(f, m, sel) => (sel.v ? <span className="font-semibold">{sel.v}</span> : '')} />
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full min-w-[560px] border-separate text-[11px]" style={{ borderSpacing: 2 }}>
          <thead>
            <tr>
              <th className="sticky left-0 bg-white px-1 text-left font-semibold text-slate-500">Personal</th>
              {meses.map(m => <th key={m} className="w-12 font-semibold text-slate-500">{MESES_CORTOS[m - 1]}</th>)}
              <th className="w-14 text-right font-semibold text-slate-500">Total días</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f, i) => (
              <tr key={`${f.nombre}-${i}`}>
                <th scope="row" className="sticky left-0 max-w-[220px] bg-white px-1 text-left font-medium text-slate-700" title={`${f.nombre} · ${f.area || 'Sin área'}`}>
                  <span className="block truncate">{f.nombre}</span>
                  <span className="block truncate text-[10px] font-normal text-slate-400">{f.area || 'Sin área'}</span>
                </th>
                {meses.map(m => {
                  const v = f.meses[m] || 0;
                  const tope = diasDelMes(anio, m);
                  const k = `${i}-${m}`;
                  const sel = { k, f, m, v, tope };
                  return (
                    <td key={m} tabIndex={0}
                      onMouseEnter={() => setActivo(sel)} onFocus={() => setActivo(sel)} onClick={() => setActivo(sel)}
                      aria-label={`${f.nombre}, ${MESES_LARGOS[m - 1]}: ${v} de ${tope} días en descanso médico`}
                      className={`h-9 rounded-[4px] text-center font-semibold tabular-nums outline-none ${activo?.k === k ? 'ring-2 ring-slate-900' : ''}`}
                      style={{ backgroundColor: colorCalor(v, max), color: tintaCalor(v, max) }}>
                      {v || ''}
                    </td>
                  );
                })}
                <td className="text-right font-bold tabular-nums text-slate-800">{fmt(f.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div role="status" className="sticky bottom-2 z-10 mt-2 min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-[12px] text-slate-600 shadow-md sm:static sm:border-0 sm:bg-slate-50 sm:shadow-none">
        {activo ? (
          <>
            <p><b className="text-slate-900">{activo.f.grado ? `${activo.f.grado} ` : ''}{activo.f.nombre}</b> · {MESES_LARGOS[activo.m - 1]} {anio}: <b className="text-slate-900">{fmt(activo.v)} de {activo.tope}</b> días en descanso médico</p>
            {activo.v > 0 && <p className="mt-0.5 text-slate-500">{(activo.f.tramos[activo.m] || []).map(([a, b]) => rangoCorto(a, b)).join(' · ')}</p>}
          </>
        ) : <p>Pase el cursor o toque una celda para ver las fechas de ese descanso.</p>}
      </div>
      <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-500" aria-hidden="true">
        <span>Menos días</span>
        <span className="h-2.5 w-4 rounded-sm" style={{ backgroundColor: '#f0efec' }} />
        {PASOS_CALOR.map(c => <span key={c} className="h-2.5 w-4 rounded-sm" style={{ backgroundColor: c }} />)}
        <span>Más días</span>
      </div>
    </div>
  );
};

/** Areas (filas) x meses: SUMA de los dias de DM de las personas del area. Cada
 *  celda dice cuantas personas suma y, al tocarla, quienes y cuantos dias cada una. */
const MapaCalorAreas = ({ filas, meses, anio }) => {
  const [activo, setActivo] = useState(null);
  const max = Math.max(1, ...filas.flatMap(f => meses.map(m => f.meses[m] || 0)));
  if (!filas.length) return <p className="py-8 text-center text-[13px] text-slate-400">Sin descansos en el año</p>;
  const elegir = (f, i, m, aplicar) => {
    const v = f.meses[m] || 0, n = (f.quienes[m] || []).length;
    const sel = { k: `${i}-${m}`, f, m, v, n, etiqueta: `${f.area}, ${MESES_LARGOS[m - 1]}: ${v} días sumando ${n} persona(s)` };
    if (aplicar) setActivo(sel);
    return sel;
  };
  return (
    <div className="relative">
      <CalorMovil filas={filas} meses={meses} max={max} activo={activo} elegir={elegir}
        nombre={f => f.area} sub={f => `${fmt(f.personas)} persona(s) con DM en el año`}
        celda={(f, m, sel) => (sel.v ? (
          <span className="flex flex-col items-center leading-none">
            <span className="font-semibold">{sel.v}</span>
            <span className="mt-0.5 text-[9px] opacity-80">{sel.n} p.</span>
          </span>
        ) : '')} />
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full min-w-[560px] border-separate text-[11px]" style={{ borderSpacing: 2 }}>
          <thead>
            <tr>
              <th className="sticky left-0 bg-white px-1 text-left font-semibold text-slate-500">Área</th>
              {meses.map(m => <th key={m} className="w-12 font-semibold text-slate-500">{MESES_CORTOS[m - 1]}</th>)}
              <th className="w-14 text-right font-semibold text-slate-500">Total días</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f, i) => (
              <tr key={f.area}>
                <th scope="row" className="sticky left-0 max-w-[220px] bg-white px-1 text-left font-medium text-slate-700" title={f.area}>
                  <span className="block truncate">{f.area}</span>
                  <span className="block truncate text-[10px] font-normal text-slate-400">{fmt(f.personas)} persona(s) con DM en el año</span>
                </th>
                {meses.map(m => {
                  const v = f.meses[m] || 0;
                  const n = (f.quienes[m] || []).length;
                  const k = `${i}-${m}`;
                  const sel = { k, f, m, v };
                  return (
                    <td key={m} tabIndex={0}
                      onMouseEnter={() => setActivo(sel)} onFocus={() => setActivo(sel)} onClick={() => setActivo(sel)}
                      aria-label={`${f.area}, ${MESES_LARGOS[m - 1]}: ${v} días sumando ${n} persona(s)`}
                      className={`h-9 rounded-[4px] text-center tabular-nums outline-none ${activo?.k === k ? 'ring-2 ring-slate-900' : ''}`}
                      style={{ backgroundColor: colorCalor(v, max), color: tintaCalor(v, max) }}>
                      {v ? (
                        <span className="flex flex-col leading-none">
                          <span className="font-semibold">{v}</span>
                          <span className="mt-0.5 text-[9px] opacity-80">{n} p.</span>
                        </span>
                      ) : ''}
                    </td>
                  );
                })}
                <td className="text-right font-bold tabular-nums text-slate-800">{fmt(f.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div role="status" className="sticky bottom-2 z-10 mt-2 min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-[12px] text-slate-600 shadow-md sm:static sm:border-0 sm:bg-slate-50 sm:shadow-none">
        {activo ? (
          <>
            <p><b className="text-slate-900">{activo.f.area}</b> · {MESES_LARGOS[activo.m - 1]} {anio}: <b className="text-slate-900">{fmt(activo.v)} días</b>{activo.v > 0 ? ` sumando a ${(activo.f.quienes[activo.m] || []).length} persona(s)` : ''}</p>
            {activo.v > 0 && (
              <p className="mt-0.5 text-slate-500">
                = {[...(activo.f.quienes[activo.m] || [])].sort((a, b) => b.dias - a.dias).map(q => `${q.nombre.split(',')[0]} ${q.dias} d`).join(' + ')}
              </p>
            )}
          </>
        ) : <p>Ejemplo: "61 · 5 p." quiere decir 61 días en total entre 5 personas. Toque una celda para ver el detalle.</p>}
      </div>
      <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-500" aria-hidden="true">
        <span>Menos días</span>
        <span className="h-2.5 w-4 rounded-sm" style={{ backgroundColor: '#f0efec' }} />
        {PASOS_CALOR.map(c => <span key={c} className="h-2.5 w-4 rounded-sm" style={{ backgroundColor: c }} />)}
        <span>Más días</span>
      </div>
    </div>
  );
};

const rangoCorto = (a, b) => {
  const f = (iso) => `${Number(iso.slice(8, 10))} ${MESES_CORTOS[Number(iso.slice(5, 7)) - 1].toLowerCase()}`;
  return a === b ? f(a) : `${f(a)} – ${f(b)}`;
};

const Cifra = ({ valor, etiqueta, detalle, Icono }) => (
  <div className="min-w-0 px-4 py-3.5 sm:px-5">
    <p className="flex items-center gap-1.5 text-[12px] font-semibold text-slate-500"><Icono className="h-4 w-4 flex-shrink-0 text-slate-400" aria-hidden="true" /><span className="truncate">{etiqueta}</span></p>
    <p className="mt-1.5 text-[30px] font-bold leading-none text-slate-900">{valor}</p>
    <p className="mt-1 text-[11.5px] text-slate-500">{detalle}</p>
  </div>
);

/** Franja "situacion de hoy": lo que el jefe necesita saber al abrir el panel. */
const SituacionHoy = ({ datos, hoy }) => {
  const [verTodos, setVerTodos] = useState(false);
  const enDm = datos.en_descanso_hoy || [];
  const exos = datos.exos_vigentes;
  const estados = Object.fromEntries((datos.solicitudes?.por_estado || []).map(e => [e.estado, e.total]));
  const lista = verTodos ? enDm : enDm.slice(0, 6);
  return (
    <section aria-label="Situación de hoy" className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 px-4 py-2.5 sm:px-5">
        <h3 className="flex items-center gap-2 text-[14px] font-bold text-slate-900">
          <span className="h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />Situación de hoy
        </h3>
        <p className="text-[12px] text-slate-500 first-letter:uppercase">{hoy.toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
      </header>
      <div className="grid grid-cols-2 divide-slate-100 lg:grid-cols-4 lg:divide-x">
        <Cifra valor={datos.sinRol ? '—' : fmt(enDm.length)} etiqueta="En descanso médico" detalle="según el rol de hoy" Icono={Stethoscope} />
        <Cifra valor={exos ? fmt(exos.length) : '—'} etiqueta="Exonerados" detalle="de esfuerzo físico, vigentes" Icono={ShieldAlert} />
        <Cifra valor={fmt(estados.PENDIENTE || 0)} etiqueta="Solicitudes en curso" detalle="esperando firma" Icono={Clock} />
        <Cifra valor={fmt(estados.VENCIDA || 0)} etiqueta="Vencidas sin decidir" detalle="en el año" Icono={Hourglass} />
      </div>
      {enDm.length > 0 && (
        <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-3 sm:px-5">
          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">En descanso médico hoy</p>
          <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {lista.map((p, i) => (
              <li key={`${p.nombre}-${i}`} className="min-w-0 text-[12.5px]">
                <p className="truncate font-semibold text-slate-800">{p.grado ? `${p.grado} ` : ''}{p.nombre}</p>
                <p className="truncate text-[11.5px] text-slate-500">{p.area || 'Sin área'} · {rangoCorto(p.inicio, p.fin)} ({p.dias} d)</p>
              </li>
            ))}
          </ul>
          {enDm.length > 6 && (
            <button type="button" onClick={() => setVerTodos(v => !v)} className="mt-2 text-[12px] font-semibold text-emerald-700 underline-offset-2 hover:underline">
              {verTodos ? 'Ver menos' : `Ver los ${enDm.length}`}
            </button>
          )}
        </div>
      )}
    </section>
  );
};

/* ============================================================
   PANEL
   ============================================================ */
const SECCIONES = [
  { k: 'resumen', label: 'Resumen', icono: BarChart3 },
  { k: 'descansos', label: 'Descansos médicos', icono: Stethoscope },
  { k: 'exoneraciones', label: 'Exoneraciones', icono: ShieldAlert },
  { k: 'cambios', label: 'Cambios de turno', icono: Repeat },
  { k: 'medicos', label: 'Médicos', icono: Stethoscope },
  { k: 'personal', label: 'Personal', icono: Users },
];
const MEDIDAS_DESCANSO = [{ k: 'dias_descanso', label: 'Días' }, { k: 'personas_descanso', label: 'Personas' }];
const MEDIDAS_EXO = [{ k: 'exoneraciones', label: 'Registros' }, { k: 'personas_exoneracion', label: 'Personas' }, { k: 'dias_exoneracion', label: 'Días' }];
// Solo la solicitud aprobada es un cambio de turno (oficios y ediciones directas van en la nota).
const SERIES_CAMBIOS = [{ clave: 'cambios_solicitud', nombre: 'Solicitudes aprobadas', color: SERIE[0] }];
const notaAjustes = (a) => {
  const partes = [a?.oficio ? `${fmt(a.oficio)} por oficio` : '', a?.directo ? `${fmt(a.directo)} ediciones directas del administrador` : ''].filter(Boolean);
  return `Solo solicitudes aprobadas, por mes del rol.${partes.length ? ` No se cuentan: ${partes.join(' y ')} (ver tabla).` : ''}`;
};
const SERIES_MEDICO = [
  { clave: 'descansos', nombre: 'Descansos médicos', color: SERIE[0] },
  { clave: 'exoneraciones', nombre: 'Exoneraciones', color: SERIE[1] },
];

const PanelMetricas = ({ onClose }) => {
  const hoy = ahoraLima();
  const anioActual = hoy.getFullYear();
  const hoyISO = `${anioActual}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
  const [anio, setAnio] = useState(anioActual);
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [seccion, setSeccion] = useState('resumen');
  const [medidaDesc, setMedidaDesc] = useState('dias_descanso');
  const [medidaExo, setMedidaExo] = useState('exoneraciones');

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try {
      const [met, rep, exos] = await Promise.all([
        apiClient.getMetricas(anio),
        apiClient.getReporteDescansos(anio).catch(() => null),
        apiClient.getExoneraciones(anio).catch(() => null),
      ]);
      const base = rep ? conDescansosDelRol(soloSolicitudes(met), rep, hoyISO) : { ...soloSolicitudes(met), sinRol: true };
      setDatos({ ...base, exos_vigentes: exos ? (exos.exoneraciones || []).filter(e => e.vigente) : null });
    } catch (e) {
      setError(e.message || 'No se pudieron cargar las métricas.');
    } finally {
      setCargando(false);
    }
  }, [anio, hoyISO]);
  useEffect(() => { cargar(); }, [cargar]);

  const anios = useMemo(() => Array.from({ length: Math.max(1, anioActual - 2025) + 1 }, (_, i) => anioActual + 1 - i).filter(a => a >= 2026), [anioActual]);

  const porMes = useMemo(() => (datos?.por_mes || []).map(m => ({
    etiqueta: MESES_CORTOS[m.mes - 1], titulo: `${MESES_LARGOS[m.mes - 1][0].toUpperCase()}${MESES_LARGOS[m.mes - 1].slice(1)} ${anio}`, valores: m, m,
  })), [datos, anio]);

  // Hallazgos en lenguaje claro (lo que un jefe miraria primero).
  const hallazgos = useMemo(() => {
    if (!datos) return [];
    const k = datos.kpis;
    const out = [];
    // Empates: se nombran todos los meses con el maximo (antes se nombraba solo el primero).
    // En dias. Empates: se nombran todos los meses con el maximo.
    const topeDm = Math.max(0, ...(datos.por_mes || []).map(m => m.dias_descanso));
    const picos = (datos.por_mes || []).filter(m => topeDm && m.dias_descanso === topeDm);
    if (picos.length) out.push(`${picos.length > 1 ? `Los meses con más días de descanso médico fueron ${picos.map(m => MESES_LARGOS[m.mes - 1]).join(' y ')}` : `El mes con más días de descanso médico fue ${MESES_LARGOS[picos[0].mes - 1]}`}: ${fmt(topeDm)} días en total, sumando a ${fmt(picos[0].personas_descanso)} persona(s).`);
    const sem = [...(datos.por_dia_semana || [])].sort((a, b) => b.descansos - a.descansos)[0];
    if (sem && k.descansos >= 5 && pct(sem.descansos, k.descansos) >= 30) {
      out.push(`${pct(sem.descansos, k.descansos)}% de los descansos empiezan un ${sem.dia.toLowerCase()} (lo esperable al azar es ~14%).`);
    }
    const cortos = (datos.duraciones || [])[0]?.descansos || 0;
    if (k.descansos >= 5 && pct(cortos, k.descansos) >= 50) out.push(`${pct(cortos, k.descansos)}% de los descansos son de 1 o 2 días.`);
    // Medico, especialidad y CIE-10 solo existen en las constancias del panel: con
    // pocas constancias no se saca conclusion del anio, se informa la cobertura.
    if (cobertura(datos) < COBERTURA_MIN) {
      out.push(`Solo ${fmt(datos.constancias_dm)} de ${fmt(k.descansos)} descansos médicos (${pct(datos.constancias_dm, k.descansos)}%) tienen médico y diagnóstico registrados: todavía no se puede decir qué médico otorga más ni qué diagnóstico predomina.`);
    } else {
      const med = (datos.medicos || [])[0];
      if (med && med.total > 0) out.push(`${med.medico} es quien más otorgó: ${fmt(med.descansos)} descanso(s) y ${fmt(med.exoneraciones)} exoneración(es).`);
      const esp = (datos.especialidades || [])[0];
      if (esp && esp.descansos > 0) out.push(`La especialidad con más descansos es ${esp.especialidad} (${pct(esp.descansos, datos.constancias_dm ?? k.descansos)}% de los que tienen constancia).`);
      const dg = (datos.diagnosticos || [])[0];
      if (dg) out.push(`Diagnóstico más registrado: ${dg.codigo}${dg.descripcion ? ` (${dg.descripcion})` : ''}, ${veces(dg.descansos + dg.exoneraciones)}.`);
    }
    const ar = (datos.areas || [])[0];
    if (ar && ar.dias_descanso > 0) out.push(`El área con más días de descanso médico es ${ar.area}: ${fmt(ar.dias_descanso)} días en el año, sumando a ${fmt(ar.personas_descanso)} persona(s).`);
    const venc = (datos.solicitudes?.por_estado || []).find(e => e.estado === 'VENCIDA')?.total || 0;
    if (venc) out.push(`${fmt(venc)} solicitud(es) de cambio vencieron sin que nadie decidiera a tiempo.`);
    return out;
  }, [datos]);

  const k = datos?.kpis;
  const vacioAnio = datos && !k.descansos && !k.exoneraciones && !k.cambios && !k.solicitudes;

  // Descansos: solo los meses que tienen pestana de rol (sin ella no hay dato, no es "cero").
  const mesesDm = datos?.meses_rol?.length ? porMes.filter(d => datos.meses_rol.includes(d.m.mes)) : porMes;
  const graficoMes = (titulo, subtitulo, medidas, medida, setMedida, tablaCols, meses = porMes) => (
    <Grafico titulo={titulo} subtitulo={subtitulo}
      acciones={medidas && <Medida opciones={medidas} valor={medida} onChange={setMedida} />}
      tabla={<Tabla columnas={['Mes', ...tablaCols.map(c => c.label)]} filas={meses.map(d => [d.titulo, ...tablaCols.map(c => fmt(d.m[c.k]))])} />}>
      <Columnas datos={meses} series={[{ clave: medida, nombre: medidas.find(o => o.k === medida).label, color: SERIE[0] }]} />
    </Grafico>
  );

  return (
    <ModalBase
      onClose={onClose}
      titulo="Métricas del personal"
      subtitulo={`Año ${anio} · descansos, exoneraciones, cambios de turno y médicos`}
      icono={BarChart3}
      ancho="sm:max-w-6xl"
      pantallaCompleta
      z="z-[300]"
      cuerpoClassName="p-0"
      fondoCuerpo="bg-slate-50"
      accionesCabecera={(
        <button type="button" onClick={cargar} disabled={cargando} aria-label="Actualizar"
          className="grid h-10 w-10 place-items-center rounded-full hover:bg-white/15 active:bg-white/25 disabled:opacity-50">
          <RefreshCw className={`h-5 w-5 ${cargando ? 'animate-spin' : ''}`} />
        </button>
      )}
    >
      {/* Una sola fila de filtros para todo el panel */}
      <div className="sticky top-0 z-20 space-y-2 border-b border-slate-200 bg-slate-50/95 px-4 py-2.5 backdrop-blur sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-[12px] font-bold uppercase tracking-wide text-slate-500" htmlFor="met-anio">Año</label>
          <select id="met-anio" value={anio} onChange={e => setAnio(Number(e.target.value))}
            className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] font-semibold text-slate-800">
            {anios.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
          {cargando && datos && <span className="text-[12px] text-slate-400">Actualizando…</span>}
        </div>
        <div className="flex gap-1.5 overflow-x-auto scrollbar-none" role="tablist">
          {SECCIONES.map(s => {
            const Icono = s.icono;
            return (
              <button key={s.k} type="button" role="tab" aria-selected={seccion === s.k} onClick={() => setSeccion(s.k)}
                className={`flex h-9 flex-shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-bold ${seccion === s.k ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600'}`}>
                <Icono className="h-4 w-4" />{s.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className={`space-y-4 p-4 sm:p-5 transition-opacity ${cargando && datos ? 'opacity-60' : ''}`}>
        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] font-semibold text-red-700">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" /><span className="flex-1">{error}</span>
            <button type="button" onClick={cargar} className="underline">Reintentar</button>
          </div>
        )}

        {datos && (
          <p className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[12px] text-slate-600">
            <AlertTriangle className={`mt-0.5 h-3.5 w-3.5 flex-shrink-0 ${datos.sinRol ? 'text-amber-600' : 'text-slate-400'}`} />
            {datos.sinRol
              ? <span>No se pudo leer el rol: los descansos médicos mostrados son solo los que tienen constancia en el panel (incompletos). Pulse actualizar.</span>
              : <span><b>Fuente de los datos.</b> Descansos médicos: celdas DESCANSO MÉDICO del rol ({datos.meses_rol.length ? `${datos.meses_rol.map(m => MESES_CORTOS[m - 1]).join(', ')}` : 'sin meses'}). Médicos, especialidades y CIE-10: solo los {fmt(datos.constancias_dm)} descanso(s) con constancia registrada en el panel. Exoneraciones: su registro. <b>Cómo se cuenta:</b> todo en <b>días</b>. Cada día marcado DESCANSO MÉDICO en el rol es 1 día (no son horas ni turnos). El total de un mes o de un área suma los días de todas sus personas; por eso puede pasar de 31. Una persona nunca pasa de los días del mes. Un <i>cambio de turno</i> es solo una solicitud aprobada.</span>}
          </p>
        )}

        {!datos && cargando && (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-busy="true">
            {[0, 1, 2, 3, 4, 5, 6, 7].map(i => <div key={i} className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white" />)}
          </div>
        )}

        {datos && vacioAnio && (
          <p className="rounded-2xl border border-dashed border-slate-300 bg-white py-12 text-center text-[14px] text-slate-500">Aún no hay registros en {anio}.</p>
        )}

        {datos && !vacioAnio && seccion === 'resumen' && (() => {
          // Mes de referencia: el actual si se mira el anio en curso; si no, diciembre.
          const mesRef = anio === anioActual ? hoy.getMonth() + 1 : 12;
          const mesPrevio = mesRef > 1 ? mesRef - 1 : null;
          const primerMes = Math.min(mesRef, ...(datos.meses_rol?.length ? datos.meses_rol : [1]));
          const m = (n) => datos.por_mes[n - 1] || {};
          const serie = (campo) => datos.por_mes.filter(x => x.mes >= primerMes).map(x => ({ mes: x.mes, v: x[campo] || 0 }));
          const tarjeta = (Icono, etiqueta, campo, unidad, pie) => (
            <Tarjeta icono={Icono} etiqueta={`${etiqueta} · ${MESES_CORTOS[mesRef - 1].toLowerCase()}`} valor={fmt(m(mesRef)[campo] || 0)} unidad={unidad}
              variacion={<Variacion actual={m(mesRef)[campo] || 0} previo={mesPrevio ? m(mesPrevio)[campo] || 0 : null} mesPrevio={mesPrevio} />}
              tendencia={<Tendencia serie={serie(campo)} mesRef={mesRef} etiqueta={etiqueta} />} pie={pie} />
          );
          return (
          <>
            <SituacionHoy datos={datos} hoy={hoy} />
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {tarjeta(Stethoscope, 'Días de descanso médico', 'dias_descanso', 'días', `Año: ${fmt(k.dias_descanso)} días · suma de ${fmt(k.personas_descanso)} persona(s)`)}
              {tarjeta(CalendarDays, 'Personas con DM', 'personas_descanso', '', `Año: ${fmt(k.personas_descanso)} · prom. ${fmt(k.promedio_dias_persona)} días por persona`)}
              {tarjeta(ShieldAlert, 'Exoneraciones', 'exoneraciones', '', `Año: ${fmt(k.exoneraciones)} · ${fmt(k.dias_exoneracion)} días`)}
              {tarjeta(Repeat, 'Solicitudes aprobadas', 'cambios', '', `Año: ${fmt(k.cambios)} · aprobación ${k.tasa_aprobacion === null ? '—' : `${k.tasa_aprobacion}%`}`)}
            </div>
            {hallazgos.length > 0 && (
              <section className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
                <h3 className="mb-2 flex items-center gap-1.5 text-[13px] font-bold text-emerald-900"><Lightbulb className="h-4 w-4" /> Lo más relevante del año</h3>
                <ul className="space-y-1.5">
                  {hallazgos.map(h => <li key={h} className="flex gap-2 text-[13px] text-slate-700"><span className="mt-[7px] h-1.5 w-1.5 flex-shrink-0 rounded-full bg-emerald-600" />{h}</li>)}
                </ul>
              </section>
            )}
            <div className="grid gap-4 lg:grid-cols-2">
              {graficoMes('Descansos médicos por mes', datos.meses_rol?.length && datos.meses_rol.length < 12 ? 'Días en DM que caen en cada mes, sumando a todas las personas · solo meses con rol cargado' : 'Días en DM que caen en cada mes, sumando a todas las personas', MEDIDAS_DESCANSO, medidaDesc, setMedidaDesc, MEDIDAS_DESCANSO, mesesDm)}
              <Grafico titulo="Cambios de turno por mes" subtitulo={notaAjustes(datos.ajustes)}
                tabla={<Tabla columnas={['Mes', 'Solicitudes aprobadas', 'Por oficio (no cuenta)', 'Directo del administrador (no cuenta)']} filas={porMes.map(d => [d.titulo, fmt(d.m.cambios_solicitud), fmt(d.m.cambios_oficio), fmt(d.m.cambios_directo)])} />}>
                <Columnas datos={porMes} series={SERIES_CAMBIOS} />
              </Grafico>
            </div>
            {datos.calor_areas && (
              <Grafico titulo="Días de descanso médico por área y mes"
                subtitulo="Cada número suma los días en DESCANSO MÉDICO de todas las personas del área en ese mes; por eso puede pasar de 31. Toque una celda para ver quiénes lo forman."
                tabla={<Tabla columnas={['Área', 'Personas', ...datos.meses_rol.map(x => MESES_CORTOS[x - 1]), 'Total días']}
                  filas={datos.calor_areas.map(f => [f.area, fmt(f.personas), ...datos.meses_rol.map(x => fmt(f.meses[x] || 0)), fmt(f.total)])} />}>
                <MapaCalorAreas filas={datos.calor_areas.slice(0, 12)} meses={datos.meses_rol} anio={anio} />
                {datos.calor_areas.length > 12 && <p className="mt-1 text-[11.5px] text-slate-500">Se muestran las 12 áreas con más días; "Ver tabla" muestra las {datos.calor_areas.length}.</p>}
              </Grafico>
            )}
            {datos.calor_personas && (
              <Grafico titulo="Días de descanso médico por persona y mes" subtitulo="Cada número es cuántos días de ese mes la persona estuvo en DESCANSO MÉDICO según el rol (máximo, los días del mes)."
                tabla={<Tabla izq={[0, 1]} columnas={['Personal', 'Área', ...datos.meses_rol.map(x => MESES_CORTOS[x - 1]), 'Total días']}
                  filas={datos.calor_personas.map(f => [`${f.grado ? `${f.grado} ` : ''}${f.nombre}`, f.area || '—', ...datos.meses_rol.map(x => fmt(f.meses[x] || 0)), fmt(f.total)])} />}>
                <MapaCalor filas={datos.calor_personas.slice(0, 15)} meses={datos.meses_rol} anio={anio} />
                {datos.calor_personas.length > 15 && <p className="mt-1 text-[11.5px] text-slate-500">Se muestran las 15 personas con más días; "Ver tabla" muestra las {datos.calor_personas.length}.</p>}
              </Grafico>
            )}
            {datos.a_revisar?.length > 0 && (
              <section className="rounded-2xl border border-slate-200 bg-white p-4">
                <header className="mb-3">
                  <h3 className="flex items-center gap-1.5 text-[14px] font-bold text-slate-900"><Flag className="h-4 w-4 text-[#c2410c]" aria-hidden="true" /> Personal a revisar ({fmt(datos.a_revisar.length)})</h3>
                  <p className="text-[12px] text-slate-500">Personas con 3 o más descansos médicos en el año. Solo hechos del rol: cuántas veces, cuántos días y cuántos fueron cortos.</p>
                </header>
                <Tabla izq={[0, 1]} columnas={['Personal', 'Área', 'Días', 'Veces', 'Prom. días por vez', 'Veces de 1–2 días']}
                  filas={datos.a_revisar.map(p => [`${p.grado ? `${p.grado} ` : ''}${p.nombre}`, p.area || '—', fmt(p.dias), fmt(p.episodios), fmt(p.promedio), fmt(p.cortos)])} />
              </section>
            )}
          </>
          );
        })()}

        {datos && !vacioAnio && seccion === 'descansos' && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Indicador etiqueta="Días de descanso médico" valor={fmt(k.dias_descanso)} detalle="suma de los días de todas las personas" />
              <Indicador etiqueta="Personas con DM" valor={fmt(k.personas_descanso)} />
              <Indicador etiqueta="Promedio por persona" valor={`${fmt(k.promedio_dias_persona)} d`} detalle="días en el año" />
              <Indicador etiqueta="Mes con más días" valor={k.mes_pico_descansos ? MESES_CORTOS[k.mes_pico_descansos - 1] : '—'} />
            </div>
            {graficoMes('Descansos médicos por mes', 'Días en DM de cada mes (suma de todas las personas) o personas con al menos un día', MEDIDAS_DESCANSO, medidaDesc, setMedidaDesc, MEDIDAS_DESCANSO, mesesDm)}
            <div className="grid gap-4 lg:grid-cols-2">
              <Grafico titulo="Días de descanso médico por día de la semana" subtitulo="Cuántos días en DM caen en lunes, martes…"
                tabla={<Tabla columnas={['Día', 'Días en DM', '%']} filas={datos.por_dia_semana.map(d => [d.dia, fmt(d.dias ?? d.descansos), `${pct(d.dias ?? d.descansos, k.dias_descanso)}%`])} />}>
                <Columnas alto={170} datos={datos.por_dia_semana.map(d => ({ etiqueta: d.dia.slice(0, 3), titulo: d.dia, valores: { dias: d.dias ?? d.descansos } }))}
                  series={[{ clave: 'dias', nombre: 'Días en DM', color: SERIE[0] }]} />
              </Grafico>
              <Grafico titulo="Duración de cada descanso" subtitulo="Días seguidos en DM cada vez: cuántas veces duró 1–2 días, 3–5 días…"
                tabla={<Tabla columnas={['Duración', 'Descansos', '%']} filas={datos.duraciones.map(d => [d.rango, fmt(d.descansos), `${pct(d.descansos, k.descansos)}%`])} />}>
                <Columnas alto={170} datos={datos.duraciones.map(d => ({ etiqueta: d.rango, valores: d }))}
                  series={[{ clave: 'descansos', nombre: 'Descansos', color: SERIE[0] }]} />
              </Grafico>
              <Grafico titulo="Áreas con más días de descanso médico" subtitulo="Días del año, sumando a todas las personas del área"
                tabla={<Tabla columnas={['Área', 'Días de DM', 'Personas']} filas={datos.areas.filter(a => a.dias_descanso).map(a => [a.area, fmt(a.dias_descanso), fmt(a.personas_descanso)])} />}>
                <Barras filas={datos.areas.filter(a => a.dias_descanso).slice(0, 10).map(a => ({ nombre: a.area, detalle: `${fmt(a.personas_descanso)} persona(s)`, valores: { d: a.dias_descanso } }))}
                  series={[{ clave: 'd', nombre: 'Días', color: SERIE[0] }]} />
              </Grafico>
              <Grafico titulo="Diagnósticos registrados (CIE-10)" subtitulo={`Solo los ${fmt(datos.constancias_dm ?? k.descansos)} descansos con constancia; cuenta registros, no personas`}
                tabla={<Tabla izq={[0, 1]} columnas={['Código', 'Diagnóstico', 'Descansos']} filas={datos.diagnosticos.filter(d => d.descansos).map(d => [d.codigo, d.descripcion || '—', fmt(d.descansos)])} />}>
                <Barras filas={datos.diagnosticos.filter(d => d.descansos).slice(0, 10).map(d => ({ nombre: d.codigo, detalle: d.descripcion, valores: { n: d.descansos } }))}
                  series={[{ clave: 'n', nombre: 'Descansos', color: SERIE[0] }]} vacio="Sin diagnósticos CIE-10 registrados" />
              </Grafico>
            </div>
          </>
        )}

        {datos && !vacioAnio && seccion === 'exoneraciones' && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
              <Indicador etiqueta="Exoneraciones" valor={fmt(k.exoneraciones)} />
              <Indicador etiqueta="Personas distintas" valor={fmt(k.personas_exoneracion)} />
              <Indicador etiqueta="Días exonerados" valor={fmt(k.dias_exoneracion)} />
            </div>
            {graficoMes('Exoneraciones de esfuerzo físico por mes', 'Cuentan en el mes en que empiezan', MEDIDAS_EXO, medidaExo, setMedidaExo, MEDIDAS_EXO)}
            <div className="grid gap-4 lg:grid-cols-2">
              <Grafico titulo="Áreas con más exoneraciones"
                tabla={<Tabla columnas={['Área', 'Exoneraciones', 'Días']} filas={datos.areas.filter(a => a.exoneraciones).map(a => [a.area, fmt(a.exoneraciones), fmt(a.dias_exoneracion)])} />}>
                <Barras filas={datos.areas.filter(a => a.exoneraciones).sort((a, b) => b.exoneraciones - a.exoneraciones).slice(0, 10).map(a => ({ nombre: a.area, detalle: `${fmt(a.dias_exoneracion)} día(s)`, valores: { n: a.exoneraciones } }))}
                  series={[{ clave: 'n', nombre: 'Exoneraciones', color: SERIE[0] }]} />
              </Grafico>
              <Grafico titulo="Diagnósticos de las exoneraciones (CIE-10)"
                tabla={<Tabla izq={[0, 1]} columnas={['Código', 'Diagnóstico', 'Exoneraciones']} filas={datos.diagnosticos.filter(d => d.exoneraciones).map(d => [d.codigo, d.descripcion || '—', fmt(d.exoneraciones)])} />}>
                <Barras filas={datos.diagnosticos.filter(d => d.exoneraciones).sort((a, b) => b.exoneraciones - a.exoneraciones).slice(0, 10).map(d => ({ nombre: d.codigo, detalle: d.descripcion, valores: { n: d.exoneraciones } }))}
                  series={[{ clave: 'n', nombre: 'Exoneraciones', color: SERIE[0] }]} vacio="Sin diagnósticos CIE-10 registrados" />
              </Grafico>
            </div>
          </>
        )}

        {datos && !vacioAnio && seccion === 'cambios' && (() => {
          const estados = datos.solicitudes.por_estado;
          const tipos = datos.solicitudes.por_tipo;
          return (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Indicador etiqueta="Cambios de turno" valor={fmt(k.cambios)} detalle="solo solicitudes aprobadas" />
                <Indicador etiqueta="Solicitudes" valor={fmt(k.solicitudes)} detalle={tipos.map(t => `${t.tipo}: ${fmt(t.total)}`).join(' · ')} />
                <Indicador etiqueta="Tasa de aprobación" valor={k.tasa_aprobacion === null ? '—' : `${k.tasa_aprobacion}%`} detalle="de las ya cerradas (vencidas cuentan como no aprobadas)" />
                <Indicador etiqueta="Tiempo de resolución" valor={k.horas_resolucion === null ? '—' : k.horas_resolucion < 24 ? `${fmt(k.horas_resolucion)} h` : `${fmt(Math.round(k.horas_resolucion / 2.4) / 10)} d`}
                  detalle={`mediana de ${fmt(k.solicitudes_resueltas)} solicitud(es)`} />
              </div>
              <Grafico titulo="Cambios de turno por mes" subtitulo={notaAjustes(datos.ajustes)}
                tabla={<Tabla columnas={['Mes', 'Solicitudes aprobadas', 'Por oficio (no cuenta)', 'Directo del administrador (no cuenta)']} filas={porMes.map(d => [d.titulo, fmt(d.m.cambios_solicitud), fmt(d.m.cambios_oficio), fmt(d.m.cambios_directo)])} />}>
                <Columnas datos={porMes} series={SERIES_CAMBIOS} />
              </Grafico>
              <div className="grid gap-4 lg:grid-cols-2">
                <Grafico titulo="Resultado de las solicitudes"
                  tabla={<Tabla columnas={['Estado', 'Solicitudes', '%']} filas={estados.map(e => [ESTADO[e.estado]?.label || e.estado, fmt(e.total), `${pct(e.total, k.solicitudes)}%`])} />}>
                  <ul className="space-y-2.5">
                    {estados.map(e => {
                      const m = ESTADO[e.estado] || { label: e.estado, color: '#898781', Icono: Clock };
                      const Icono = m.Icono;
                      return (
                        <li key={e.estado}>
                          <div className="flex items-center justify-between text-[12px]">
                            <span className="flex items-center gap-1.5 font-semibold text-slate-800"><Icono className="h-3.5 w-3.5" style={{ color: m.color }} />{m.label}</span>
                            <span className="tabular-nums text-slate-600"><b className="text-slate-900">{fmt(e.total)}</b> · {pct(e.total, k.solicitudes)}%</span>
                          </div>
                          <div className="mt-1 h-2.5 rounded-r-[4px]" style={{ width: `${Math.max(e.total ? 2 : 0, pct(e.total, k.solicitudes))}%`, backgroundColor: m.color }} />
                        </li>
                      );
                    })}
                  </ul>
                </Grafico>
                <Grafico titulo="Áreas con más cambios de turno"
                  tabla={<Tabla columnas={['Área', 'Cambios']} filas={datos.areas.filter(a => a.cambios).map(a => [a.area, fmt(a.cambios)])} />}>
                  <Barras filas={datos.areas.filter(a => a.cambios).sort((a, b) => b.cambios - a.cambios).slice(0, 10).map(a => ({ nombre: a.area, valores: { n: a.cambios } }))}
                    series={[{ clave: 'n', nombre: 'Cambios', color: SERIE[0] }]} />
                </Grafico>
              </div>
            </>
          );
        })()}

        {datos && !vacioAnio && seccion === 'medicos' && (
          <>
          <AvisoCobertura datos={datos} />
          <div className="grid gap-4 lg:grid-cols-2">
            <Grafico titulo="Médicos registrados" subtitulo="Descansos con constancia y exoneraciones; cuenta registros" leyenda={SERIES_MEDICO}
              tabla={<Tabla izq={[0, 1]} columnas={['Médico', 'Especialidad', 'Descansos', 'Días', 'Exoneraciones', 'Días']} filas={datos.medicos.map(m => [m.medico, m.especialidad || '—', fmt(m.descansos), fmt(m.dias_descanso), fmt(m.exoneraciones), fmt(m.dias_exoneracion)])} />}>
              <Barras filas={datos.medicos.slice(0, 10).map(m => ({ nombre: m.medico, detalle: m.especialidad, valores: m }))} series={SERIES_MEDICO} />
            </Grafico>
            <Grafico titulo="Especialidades más solicitadas" subtitulo="Descansos médicos y exoneraciones por especialidad" leyenda={SERIES_MEDICO}
              tabla={<Tabla columnas={['Especialidad', 'Descansos', 'Días', 'Exoneraciones']} filas={datos.especialidades.map(e => [e.especialidad, fmt(e.descansos), fmt(e.dias_descanso), fmt(e.exoneraciones)])} />}>
              <Barras filas={datos.especialidades.slice(0, 10).map(e => ({ nombre: e.especialidad, detalle: `${fmt(e.dias_descanso)} día(s) de descanso`, valores: e }))} series={SERIES_MEDICO} />
            </Grafico>
          </div>
          </>
        )}

        {datos && !vacioAnio && seccion === 'personal' && (
          <section className="rounded-2xl border border-slate-200 bg-white p-4">
            <h3 className="text-[14px] font-bold text-slate-900">Personal con más días de descanso médico y exoneración</h3>
            <p className="mb-3 text-[12px] text-slate-500">Los {datos.personal.length} con más días en {anio}. Es un indicador para revisar, no una conclusión: un descanso largo puede ser una cirugía o una lesión.</p>
            {datos.personal.length ? (
              <Tabla izq={[0, 1]} columnas={['Personal', 'Área', 'Veces en DM', 'Días de DM', 'Exoneraciones', 'Días exonerado', 'Cambios']}
                filas={datos.personal.map(p => [`${p.grado ? `${p.grado} ` : ''}${p.nombre}`, p.area || '—', fmt(p.descansos), fmt(p.dias_descanso), fmt(p.exoneraciones), fmt(p.dias_exoneracion), fmt(p.cambios)])} />
            ) : <p className="py-8 text-center text-[13px] text-slate-400">Sin registros en el año.</p>}
          </section>
        )}
      </div>
    </ModalBase>
  );
};

export default PanelMetricas;
