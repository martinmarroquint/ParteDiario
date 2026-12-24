// src/components/ocr/SaldoVacaciones.jsx
// Saldo anual de vacaciones: 30 dias por anio; descuentan VACACIONES y
// PERMISO A CUENTA DE VACACIONES. Lo calcula el backend desde las pestanas
// de los meses (/vacaciones/saldo) y cada rol recibe solo lo que puede ver:
// el efectivo su propio saldo, el jefe su area y el administrador todo.
import React, { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, Search, X, RefreshCw, AlertCircle, Stethoscope } from 'lucide-react';
import ModalBase, { claseInput } from '../ui/ModalBase';
import { apiClient } from './services/apiClient';
import { MESES, readSheet, getSheetMetadata, soloHojasMes, parseHoja } from './constantes';
import { esFilaPropia } from './services/rolMes';
import { tipoDeAusencia } from './ausencias';

const MES_CORTO = MESES.map(m => m.slice(0, 3));

/** Carga el saldo del anio (solo cuando `activo`). */
export const useSaldoVacaciones = (anio, activo = true) => {
  const [estado, setEstado] = useState({ cargando: false, error: '', datos: null });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!activo || !anio) return undefined;
    let vivo = true;
    setEstado(e => ({ ...e, cargando: true, error: '' }));
    apiClient.getSaldoVacaciones(anio)
      .then(datos => { if (vivo) setEstado({ cargando: false, error: '', datos }); })
      .catch(e => { if (vivo) setEstado(prev => ({ cargando: false, error: e.message || 'No se pudo cargar el saldo.', datos: prev.datos })); });
    return () => { vivo = false; };
  }, [anio, activo, version]);
  return { ...estado, recargar: () => setVersion(v => v + 1) };
};

const tonoDe = (p) => (p.excedido ? 'rojo' : p.restantes <= 5 ? 'ambar' : 'verde');
const TONOS = {
  verde: { barra: 'bg-emerald-500', texto: 'text-emerald-700' },
  ambar: { barra: 'bg-amber-500', texto: 'text-amber-700' },
  rojo: { barra: 'bg-red-500', texto: 'text-red-700' },
};

/** Barra fina usados / cupo. */
const Barra = ({ usados, cupo, tono }) => (
  <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden" aria-hidden="true">
    <div className={`h-full rounded-full ${TONOS[tono].barra}`} style={{ width: `${Math.min(100, (usados / cupo) * 100)}%` }} />
  </div>
);

const textoRestantes = (p) => (p.excedido
  ? `Excedido en ${-p.restantes} ${-p.restantes === 1 ? 'día' : 'días'}`
  : `Le quedan ${p.restantes} ${p.restantes === 1 ? 'día' : 'días'}`);

const DetalleMeses = ({ porMes }) => {
  const meses = Object.entries(porMes || {}).sort((a, b) => a[0] - b[0]);
  if (!meses.length) return <span className="text-slate-400">Sin vacaciones registradas</span>;
  return meses.map(([m, n]) => `${MES_CORTO[m - 1]} ${n}`).join(' · ');
};

/**
 * Descansos medicos PROPIOS del anio, contados en el front desde las pestanas
 * de mes (cada cuenta puede leerlas). Solo se usa la fila de la cuenta.
 * Devuelve { cargando, dias, episodios, porMes } o null si no se pudo leer.
 */
export const useMisDescansos = (anio, cuenta) => {
  const [estado, setEstado] = useState({ cargando: true, dias: 0, episodios: 0, porMes: {} });
  const clave = `${cuenta?.dni || cuenta?.usuario || ''}|${cuenta?.nombre || ''}`;
  useEffect(() => {
    if (!anio || !cuenta) { setEstado(null); return undefined; }
    let vivo = true;
    setEstado(e => ({ ...(e || { dias: 0, episodios: 0, porMes: {} }), cargando: true }));
    (async () => {
      const hojas = soloHojasMes(await getSheetMetadata()).filter(h => parseHoja(h)?.anio === Number(anio));
      const filas = await Promise.all(hojas.map(h => readSheet(h, 'A:AJ').catch(() => [])));
      let dias = 0, episodios = 0, previoDM = false;
      const porMes = {};
      hojas.forEach((h, i) => {
        const { mes, anio: a } = parseHoja(h);
        const total = new Date(a, mes, 0).getDate();
        const fila = (filas[i] || []).slice(1).find(c => c && esFilaPropia({ dni: (c[0] || '').trim(), nombre: (c[2] || '').trim() }, cuenta));
        for (let d = 1; d <= total; d++) {
          const esDM = !!fila && tipoDeAusencia((fila[4 + d] || '').trim()) === 'DM';
          if (esDM) {
            dias++;
            porMes[mes] = (porMes[mes] || 0) + 1;
            if (!previoDM) episodios++;
          }
          previoDM = esDM;
        }
      });
      if (vivo) setEstado({ cargando: false, dias, episodios, porMes });
    })().catch(() => { if (vivo) setEstado(null); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anio, clave]);
  return estado;
};

/** Linea "Descanso medico": dias y episodios del anio (solo de la cuenta). */
const LineaMisDescansos = ({ anio, dm }) => {
  if (!dm) return null;
  return (
    <div className="flex items-baseline justify-between gap-2 text-[12px]">
      <span className="flex items-center gap-1.5 font-bold text-slate-600">
        <Stethoscope className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" /> Descanso médico {anio}
      </span>
      {dm.cargando
        ? <span className="h-3 w-20 rounded bg-slate-100 animate-pulse" />
        : dm.dias === 0
          ? <span className="text-slate-400">Sin descansos</span>
          : <span className="tabular-nums text-slate-500"><span className="font-bold text-purple-700">{dm.dias} {dm.dias === 1 ? 'día' : 'días'}</span> · {dm.episodios} {dm.episodios === 1 ? 'vez' : 'veces'}</span>}
    </div>
  );
};

/* ============================================================
   TARJETA "MI SALDO" (Mi rol del efectivo)
   ============================================================ */
// `ajena`: muestra a OTRA persona (ficha del jefe/admin): "Le quedan", no "Te quedan".
export const TarjetaMiSaldo = ({ anio, usuario = null, className = '', incrustada = false, ajena = false }) => {
  const { cargando, error, datos } = useSaldoVacaciones(anio);
  // Un jefe recibe a toda su area: se busca SU registro (DNI primero).
  const cuenta = usuario || apiClient.getUser();
  const p = (datos?.personas || []).find(x => esFilaPropia(x, cuenta));
  // Sus propios descansos medicos del anio (cuantos dias y cuantas veces).
  const dm = useMisDescansos(anio, cuenta);
  const sinSaldo = error || (!cargando && !p);
  if (sinSaldo && !dm) return null; // sin dato: no ocupa espacio
  const tono = p ? tonoDe(p) : 'verde';
  if (incrustada) {
    // Dentro de la tarjeta del nombre (Mi rol): vacaciones (cuanto salio y
    // cuanto le falta) + descanso medico, sin marco.
    return (
      <div className={`border-t border-slate-100 pt-2.5 space-y-2 ${className}`} aria-busy={cargando}>
        {!sinSaldo && (<div>
        <div className="flex items-baseline justify-between gap-2 text-[12px]">
          <span className="flex items-center gap-1.5 font-bold text-slate-600">
            <CalendarCheck className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" /> Vacaciones {anio}
          </span>
          {p
            ? <span className="tabular-nums text-slate-500"><span className={`font-bold ${TONOS[tono].texto}`}>{(ajena ? textoRestantes(p) : textoRestantes(p).replace('Le quedan', 'Te quedan'))}</span> · {p.usados}/{p.cupo}</span>
            : <span className="h-3 w-24 rounded bg-slate-100 animate-pulse" />}
        </div>
        {p && <div className="mt-1.5"><Barra usados={p.usados} cupo={p.cupo} tono={tono} /></div>}
        {p && <p className="mt-1 text-[11px] text-slate-400 truncate">Salió {p.usados} {p.usados === 1 ? 'día' : 'días'}: <DetalleMeses porMes={p.por_mes} /></p>}
        </div>)}
        <LineaMisDescansos anio={anio} dm={dm} />
      </div>
    );
  }
  return (
    <section className={`rounded-2xl border border-slate-200 bg-white px-4 py-3 ${className}`} aria-busy={cargando}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="flex items-center gap-1.5 text-[13px] font-bold text-slate-700">
          <CalendarCheck className="h-4 w-4 text-slate-400" aria-hidden="true" /> Vacaciones {anio}
        </h3>
        {p && <span className={`text-[13px] font-bold tabular-nums ${TONOS[tono].texto}`}>{(ajena ? textoRestantes(p) : textoRestantes(p).replace('Le quedan', 'Te quedan'))}</span>}
      </div>
      {p ? (
        <>
          <p className="mt-0.5 text-[12px] text-slate-500 tabular-nums">{p.usados} de {p.cupo} días usados</p>
          <div className="mt-2"><Barra usados={p.usados} cupo={p.cupo} tono={tono} /></div>
          <p className="mt-1.5 text-[11px] text-slate-400"><DetalleMeses porMes={p.por_mes} /></p>
        </>
      ) : (
        <div className="mt-2 h-8 rounded bg-slate-100 animate-pulse" />
      )}
      <div className="mt-2.5 border-t border-slate-100 pt-2"><LineaMisDescansos anio={anio} dm={dm} /></div>
    </section>
  );
};

/* ============================================================
   MODAL: saldo de todo el personal visible (jefes y administrador)
   ============================================================ */
const ORDENES = [
  { k: 'restantes', label: 'Menos días disponibles' },
  { k: 'nombre', label: 'Nombre' },
];

export const ModalSaldoVacaciones = ({ isOpen, onClose, anio, areaInicial = '' }) => {
  const [anioSel, setAnioSel] = useState(anio);
  const { cargando, error, datos, recargar } = useSaldoVacaciones(anioSel, isOpen);
  const [q, setQ] = useState('');
  const [area, setArea] = useState(areaInicial);
  const [orden, setOrden] = useState('restantes');

  const personas = useMemo(() => datos?.personas || [], [datos]);
  const areas = useMemo(() => [...new Set(personas.map(p => p.area).filter(a => a && a !== 'SIN_SERVICIO'))].sort(), [personas]);
  const lista = useMemo(() => {
    const t = q.trim().toLowerCase();
    const l = personas.filter(p => (!area || p.area === area)
      && (!t || `${p.nombre} ${p.grado} ${p.dni}`.toLowerCase().includes(t)));
    return [...l].sort(orden === 'nombre'
      ? (a, b) => a.nombre.localeCompare(b.nombre)
      : (a, b) => a.restantes - b.restantes || a.nombre.localeCompare(b.nombre));
  }, [personas, area, q, orden]);

  const resumen = useMemo(() => ({
    excedidos: lista.filter(p => p.excedido).length,
    agotados: lista.filter(p => !p.excedido && p.restantes === 0).length,
    sinUsar: lista.filter(p => p.usados === 0).length,
  }), [lista]);

  if (!isOpen) return null;
  const faltan = datos?.meses_sin_hoja?.length ? datos.meses_sin_hoja : [];

  return (
    <ModalBase onClose={onClose} titulo={`Vacaciones ${anioSel}`}
      subtitulo={`${datos?.cupo ?? 30} días por año · descuentan Vacaciones y PCV`} icono={CalendarCheck}
      ancho="sm:max-w-3xl" pantallaCompleta z="z-[330]" cuerpoClassName="p-0" fondoCuerpo="bg-slate-50"
      accionesCabecera={(
        <button type="button" onClick={recargar} disabled={cargando} aria-label="Actualizar"
          className="w-10 h-10 grid place-items-center rounded-full hover:bg-white/15 disabled:opacity-50">
          <RefreshCw className={`h-5 w-5 ${cargando ? 'animate-spin' : ''}`} />
        </button>
      )}>
      <div className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur border-b border-slate-200 px-4 sm:px-5 py-3 space-y-2.5">
        <div className="grid grid-cols-3 gap-2">
          {[
            ['Excedidos', resumen.excedidos, 'text-red-700'],
            ['Sin días', resumen.agotados, 'text-amber-700'],
            ['Sin usar', resumen.sinUsar, 'text-slate-700'],
          ].map(([t, n, c]) => (
            <div key={t} className="rounded-xl border border-slate-200 bg-white px-3 py-2">
              <span className={`block text-[20px] font-extrabold tabular-nums leading-tight ${c}`}>{n}</span>
              <span className="block text-[11px] text-slate-500">{t}</span>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar por nombre o DNI" className={`${claseInput} pl-10 pr-9`} />
            {q && <button onClick={() => setQ('')} aria-label="Limpiar" className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 grid place-items-center text-slate-400"><X className="w-4 h-4" /></button>}
          </div>
          {areas.length > 1 && (
            <select value={area} onChange={e => setArea(e.target.value)} aria-label="Filtrar por área" className={`${claseInput} !w-auto max-w-[220px] truncate`}>
              <option value="">Todas las áreas</option>
              {areas.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          )}
          <select value={orden} onChange={e => setOrden(e.target.value)} aria-label="Ordenar" className={`${claseInput} !w-auto`}>
            {ORDENES.map(o => <option key={o.k} value={o.k}>{o.label}</option>)}
          </select>
          <select value={anioSel} onChange={e => setAnioSel(Number(e.target.value))} aria-label="Año" className={`${claseInput} !w-auto`}>
            {[anio - 1, anio, anio + 1].map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>
      </div>

      <div className="p-3 sm:p-5 space-y-2">
        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] font-semibold text-red-700">
            <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" /><span>{error}</span>
          </div>
        )}
        {faltan.length > 0 && faltan.length < 12 && (
          <p className="text-[12px] text-slate-500">
            Sin pestaña en el libro: {faltan.map(m => MES_CORTO[m - 1]).join(', ')} (cuentan 0 días).
          </p>
        )}
        {cargando && !personas.length ? (
          [0, 1, 2, 3].map(i => <div key={i} className="h-[72px] rounded-2xl bg-white border border-slate-200 animate-pulse" />)
        ) : lista.length === 0 ? (
          <p className="py-12 text-center text-[14px] font-semibold text-slate-500">Sin resultados</p>
        ) : (
          <ul className="space-y-2">
            {lista.map(p => {
              const tono = tonoDe(p);
              return (
                <li key={p.dni || p.nombre} className="rounded-2xl border border-slate-200 bg-white px-3.5 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[14px] sm:text-[13px] font-bold text-slate-800 truncate">{p.grado} {p.nombre}</p>
                      <p className="text-[12px] text-slate-500 truncate">{p.area || 'Sin área'}{p.dni ? ` · ${p.dni}` : ''}</p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className={`text-[13px] font-bold tabular-nums ${TONOS[tono].texto}`}>{textoRestantes(p)}</p>
                      <p className="text-[11px] text-slate-400 tabular-nums">{p.usados}/{p.cupo} usados{p.pcv ? ` · ${p.pcv} PCV` : ''}</p>
                    </div>
                  </div>
                  <div className="mt-2"><Barra usados={p.usados} cupo={p.cupo} tono={tono} /></div>
                  <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums"><DetalleMeses porMes={p.por_mes} /></p>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </ModalBase>
  );
};

export default ModalSaldoVacaciones;
