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
  CheckCircle2, XCircle, Clock, Ban, Hourglass,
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

const Tabla = ({ columnas, filas }) => (
  <div className="max-h-80 overflow-auto rounded-xl border border-slate-100">
    <table className="w-full text-[12px]">
      <thead className="sticky top-0 bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500">
        <tr>{columnas.map((c, i) => <th key={c} className={`px-3 py-2 font-bold ${i ? 'text-right' : ''}`}>{c}</th>)}</tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {filas.map((f, i) => (
          <tr key={i}>{f.map((v, j) => <td key={j} className={`px-3 py-1.5 ${j ? 'text-right tabular-nums text-slate-700' : 'text-slate-800'}`}>{v}</td>)}</tr>
        ))}
      </tbody>
    </table>
  </div>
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
  const maxIdx = datos.reduce((mi, d, i) => (total(d) > total(datos[mi]) ? i : mi), 0);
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
                  {/* Valor solo en el maximo (etiquetado selectivo) */}
                  {i === maxIdx && t > 0 && (
                    <span className="mb-1 text-[11px] font-bold tabular-nums text-slate-700">{fmt(t)}</span>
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
const MEDIDAS_DESCANSO = [{ k: 'descansos', label: 'Registros' }, { k: 'personas_descanso', label: 'Personas' }, { k: 'dias_descanso', label: 'Días' }];
const MEDIDAS_EXO = [{ k: 'exoneraciones', label: 'Registros' }, { k: 'personas_exoneracion', label: 'Personas' }, { k: 'dias_exoneracion', label: 'Días' }];
const SERIES_CAMBIOS = [
  { clave: 'cambios_solicitud', nombre: 'Solicitud aprobada', color: SERIE[0] },
  { clave: 'cambios_oficio', nombre: 'Por oficio', color: SERIE[1] },
  { clave: 'cambios_directo', nombre: 'Directo (sin oficio)', color: SERIE[2] },
];
const SERIES_MEDICO = [
  { clave: 'descansos', nombre: 'Descansos médicos', color: SERIE[0] },
  { clave: 'exoneraciones', nombre: 'Exoneraciones', color: SERIE[1] },
];

const PanelMetricas = ({ onClose }) => {
  const anioActual = ahoraLima().getFullYear();
  const [anio, setAnio] = useState(anioActual);
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [seccion, setSeccion] = useState('resumen');
  const [medidaDesc, setMedidaDesc] = useState('descansos');
  const [medidaExo, setMedidaExo] = useState('exoneraciones');

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try {
      setDatos(await apiClient.getMetricas(anio));
    } catch (e) {
      setError(e.message || 'No se pudieron cargar las métricas.');
    } finally {
      setCargando(false);
    }
  }, [anio]);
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
    const mesMax = (campo) => (datos.por_mes || []).reduce((a, m) => (m[campo] > (a?.[campo] || 0) ? m : a), null);
    const md = mesMax('descansos');
    if (md) out.push(`El mes con más descansos médicos fue ${MESES_LARGOS[md.mes - 1]}: ${fmt(md.descansos)} registro(s), ${fmt(md.dias_descanso)} día(s).`);
    const sem = [...(datos.por_dia_semana || [])].sort((a, b) => b.descansos - a.descansos)[0];
    if (sem && k.descansos >= 5 && pct(sem.descansos, k.descansos) >= 30) {
      out.push(`${pct(sem.descansos, k.descansos)}% de los descansos empiezan un ${sem.dia.toLowerCase()} (lo esperable al azar es ~14%).`);
    }
    const cortos = (datos.duraciones || [])[0]?.descansos || 0;
    if (k.descansos >= 5 && pct(cortos, k.descansos) >= 50) out.push(`${pct(cortos, k.descansos)}% de los descansos son de 1 o 2 días.`);
    const med = (datos.medicos || [])[0];
    if (med && med.total > 0) out.push(`${med.medico} es quien más otorgó: ${fmt(med.descansos)} descanso(s) y ${fmt(med.exoneraciones)} exoneración(es).`);
    const esp = (datos.especialidades || [])[0];
    if (esp && esp.descansos > 0) out.push(`La especialidad con más descansos es ${esp.especialidad} (${pct(esp.descansos, k.descansos)}% del total).`);
    const dg = (datos.diagnosticos || [])[0];
    if (dg) out.push(`Diagnóstico más frecuente: ${dg.codigo}${dg.descripcion ? ` (${dg.descripcion})` : ''}, ${veces(dg.descansos + dg.exoneraciones)}.`);
    const ar = (datos.areas || [])[0];
    if (ar && ar.dias_descanso > 0) out.push(`El área con más días de descanso es ${ar.area}: ${fmt(ar.dias_descanso)} día(s) en ${fmt(ar.descansos)} registro(s).`);
    const venc = (datos.solicitudes?.por_estado || []).find(e => e.estado === 'VENCIDA')?.total || 0;
    if (venc) out.push(`${fmt(venc)} solicitud(es) de cambio vencieron sin que nadie decidiera a tiempo.`);
    return out;
  }, [datos]);

  const k = datos?.kpis;
  const vacioAnio = datos && !k.descansos && !k.exoneraciones && !k.cambios && !k.solicitudes;

  const graficoMes = (titulo, subtitulo, medidas, medida, setMedida, tablaCols) => (
    <Grafico titulo={titulo} subtitulo={subtitulo}
      acciones={medidas && <Medida opciones={medidas} valor={medida} onChange={setMedida} />}
      tabla={<Tabla columnas={['Mes', ...tablaCols.map(c => c.label)]} filas={porMes.map(d => [d.titulo, ...tablaCols.map(c => fmt(d.m[c.k]))])} />}>
      <Columnas datos={porMes} series={[{ clave: medida, nombre: medidas.find(o => o.k === medida).label, color: SERIE[0] }]} />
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

        {!datos && cargando && (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-busy="true">
            {[0, 1, 2, 3, 4, 5, 6, 7].map(i => <div key={i} className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white" />)}
          </div>
        )}

        {datos && vacioAnio && (
          <p className="rounded-2xl border border-dashed border-slate-300 bg-white py-12 text-center text-[14px] text-slate-500">Aún no hay registros en {anio}.</p>
        )}

        {datos && !vacioAnio && seccion === 'resumen' && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Indicador icono={Stethoscope} etiqueta="Descansos médicos" valor={fmt(k.descansos)} detalle={`${fmt(k.personas_descanso)} persona(s) · ${fmt(k.dias_descanso)} días`} />
              <Indicador icono={Clock} etiqueta="Duración media" valor={`${fmt(k.promedio_dias_descanso)} d`} detalle="por descanso médico" />
              <Indicador icono={ShieldAlert} etiqueta="Exoneraciones" valor={fmt(k.exoneraciones)} detalle={`${fmt(k.personas_exoneracion)} persona(s) · ${fmt(k.dias_exoneracion)} días`} />
              <Indicador icono={Repeat} etiqueta="Cambios de turno" valor={fmt(k.cambios)} detalle={`${fmt(k.solicitudes)} solicitud(es) en el sistema`} />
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
              {graficoMes('Descansos médicos por mes', 'Cuentan en el mes en que empiezan', MEDIDAS_DESCANSO, medidaDesc, setMedidaDesc, MEDIDAS_DESCANSO)}
              <Grafico titulo="Cambios de turno por mes" subtitulo="Según el mes del rol cambiado" leyenda={SERIES_CAMBIOS}
                tabla={<Tabla columnas={['Mes', ...SERIES_CAMBIOS.map(s => s.nombre), 'Total']} filas={porMes.map(d => [d.titulo, ...SERIES_CAMBIOS.map(s => fmt(d.m[s.clave])), fmt(d.m.cambios)])} />}>
                <Columnas datos={porMes} series={SERIES_CAMBIOS} />
              </Grafico>
            </div>
          </>
        )}

        {datos && !vacioAnio && seccion === 'descansos' && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Indicador etiqueta="Registros" valor={fmt(k.descansos)} />
              <Indicador etiqueta="Personas distintas" valor={fmt(k.personas_descanso)} />
              <Indicador etiqueta="Días de descanso" valor={fmt(k.dias_descanso)} />
              <Indicador etiqueta="Mes con más descansos" valor={k.mes_pico_descansos ? MESES_CORTOS[k.mes_pico_descansos - 1] : '—'} />
            </div>
            {graficoMes('Descansos médicos por mes', 'Elija la medida: registros, personas distintas o días', MEDIDAS_DESCANSO, medidaDesc, setMedidaDesc, MEDIDAS_DESCANSO)}
            <div className="grid gap-4 lg:grid-cols-2">
              <Grafico titulo="Día de la semana en que empiezan" subtitulo="Un pico marcado en un día puede merecer revisión"
                tabla={<Tabla columnas={['Día', 'Descansos', '%']} filas={datos.por_dia_semana.map(d => [d.dia, fmt(d.descansos), `${pct(d.descansos, k.descansos)}%`])} />}>
                <Columnas alto={170} datos={datos.por_dia_semana.map(d => ({ etiqueta: d.dia.slice(0, 3), titulo: d.dia, valores: d }))}
                  series={[{ clave: 'descansos', nombre: 'Descansos', color: SERIE[0] }]} />
              </Grafico>
              <Grafico titulo="Duración de los descansos" subtitulo="Cuántos días dura cada descanso médico"
                tabla={<Tabla columnas={['Duración', 'Descansos', '%']} filas={datos.duraciones.map(d => [d.rango, fmt(d.descansos), `${pct(d.descansos, k.descansos)}%`])} />}>
                <Columnas alto={170} datos={datos.duraciones.map(d => ({ etiqueta: d.rango, valores: d }))}
                  series={[{ clave: 'descansos', nombre: 'Descansos', color: SERIE[0] }]} />
              </Grafico>
              <Grafico titulo="Áreas con más días de descanso" subtitulo="Días acumulados en el año"
                tabla={<Tabla columnas={['Área', 'Registros', 'Personas', 'Días']} filas={datos.areas.filter(a => a.descansos).map(a => [a.area, fmt(a.descansos), fmt(a.personas_descanso), fmt(a.dias_descanso)])} />}>
                <Barras filas={datos.areas.filter(a => a.dias_descanso).slice(0, 10).map(a => ({ nombre: a.area, detalle: `${fmt(a.descansos)} registro(s) · ${fmt(a.personas_descanso)} persona(s)`, valores: { d: a.dias_descanso } }))}
                  series={[{ clave: 'd', nombre: 'Días', color: SERIE[0] }]} />
              </Grafico>
              <Grafico titulo="Diagnósticos más frecuentes (CIE-10)" subtitulo="Descansos médicos por diagnóstico"
                tabla={<Tabla columnas={['Código', 'Diagnóstico', 'Descansos']} filas={datos.diagnosticos.filter(d => d.descansos).map(d => [d.codigo, d.descripcion || '—', fmt(d.descansos)])} />}>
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
                tabla={<Tabla columnas={['Código', 'Diagnóstico', 'Exoneraciones']} filas={datos.diagnosticos.filter(d => d.exoneraciones).map(d => [d.codigo, d.descripcion || '—', fmt(d.exoneraciones)])} />}>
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
                <Indicador etiqueta="Cambios de turno" valor={fmt(k.cambios)} detalle="solicitudes aprobadas + oficios + directos" />
                <Indicador etiqueta="Solicitudes" valor={fmt(k.solicitudes)} detalle={tipos.map(t => `${t.tipo}: ${fmt(t.total)}`).join(' · ')} />
                <Indicador etiqueta="Tasa de aprobación" valor={k.tasa_aprobacion === null ? '—' : `${k.tasa_aprobacion}%`} detalle="de las ya cerradas (vencidas cuentan como no aprobadas)" />
                <Indicador etiqueta="Tiempo de resolución" valor={k.horas_resolucion === null ? '—' : k.horas_resolucion < 24 ? `${fmt(k.horas_resolucion)} h` : `${fmt(Math.round(k.horas_resolucion / 2.4) / 10)} d`}
                  detalle={`mediana de ${fmt(k.solicitudes_resueltas)} solicitud(es)`} />
              </div>
              <Grafico titulo="Cambios de turno por mes" subtitulo="Según el mes del rol cambiado" leyenda={SERIES_CAMBIOS}
                tabla={<Tabla columnas={['Mes', ...SERIES_CAMBIOS.map(s => s.nombre), 'Total']} filas={porMes.map(d => [d.titulo, ...SERIES_CAMBIOS.map(s => fmt(d.m[s.clave])), fmt(d.m.cambios)])} />}>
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
          <div className="grid gap-4 lg:grid-cols-2">
            <Grafico titulo="Médicos que más otorgan" subtitulo="Descansos médicos y exoneraciones del año" leyenda={SERIES_MEDICO}
              tabla={<Tabla columnas={['Médico', 'Especialidad', 'Descansos', 'Días', 'Exoneraciones', 'Días']} filas={datos.medicos.map(m => [m.medico, m.especialidad || '—', fmt(m.descansos), fmt(m.dias_descanso), fmt(m.exoneraciones), fmt(m.dias_exoneracion)])} />}>
              <Barras filas={datos.medicos.slice(0, 10).map(m => ({ nombre: m.medico, detalle: m.especialidad, valores: m }))} series={SERIES_MEDICO} />
            </Grafico>
            <Grafico titulo="Especialidades más solicitadas" subtitulo="Descansos médicos y exoneraciones por especialidad" leyenda={SERIES_MEDICO}
              tabla={<Tabla columnas={['Especialidad', 'Descansos', 'Días', 'Exoneraciones']} filas={datos.especialidades.map(e => [e.especialidad, fmt(e.descansos), fmt(e.dias_descanso), fmt(e.exoneraciones)])} />}>
              <Barras filas={datos.especialidades.slice(0, 10).map(e => ({ nombre: e.especialidad, detalle: `${fmt(e.dias_descanso)} día(s) de descanso`, valores: e }))} series={SERIES_MEDICO} />
            </Grafico>
          </div>
        )}

        {datos && !vacioAnio && seccion === 'personal' && (
          <section className="rounded-2xl border border-slate-200 bg-white p-4">
            <h3 className="text-[14px] font-bold text-slate-900">Personal con más días de descanso médico y exoneración</h3>
            <p className="mb-3 text-[12px] text-slate-500">Los {datos.personal.length} con más días en {anio}. Es un indicador para revisar, no una conclusión: un descanso largo puede ser una cirugía o una lesión.</p>
            {datos.personal.length ? (
              <Tabla columnas={['Personal', 'Área', 'Descansos', 'Días', 'Exoneraciones', 'Días exo.', 'Cambios']}
                filas={datos.personal.map(p => [`${p.grado ? `${p.grado} ` : ''}${p.nombre}`, p.area || '—', fmt(p.descansos), fmt(p.dias_descanso), fmt(p.exoneraciones), fmt(p.dias_exoneracion), fmt(p.cambios)])} />
            ) : <p className="py-8 text-center text-[13px] text-slate-400">Sin registros en el año.</p>}
          </section>
        )}
      </div>
    </ModalBase>
  );
};

export default PanelMetricas;
