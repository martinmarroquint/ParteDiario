// src/components/ocr/SolicitudesCambioTurno.jsx
// SOLICITUD DE CAMBIO DE TURNO — v6
// Mismo lenguaje visual que el resto del sistema: ventana estandar (cabecera
// verde), turnos con sus colores reales, pasos numerados y botones de tamano
// tactil. La logica (validaciones, seleccion pendiente al continuar, clave
// anti-duplicados, payload) es la misma de la v5.
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  User, Users, ArrowRight, Loader2, Send, GitCompare, ChevronLeft, ChevronRight,
  Plus, Trash2, UserCheck, UserPlus, Search, X, Check, Scale, CalendarDays, Info,
  ChevronDown, ChevronUp,
} from 'lucide-react';
import { COLOR_PRIMARIO, TURNOS, TURNO_MAP, NOMBRE_A_CODIGO, MESES, hojaDelMesActual } from './constantes';
import { solicitudesService } from './services/solicitudesService';
import { esFilaPropia, mismoDni } from './services/rolMes';
import { ahoraLima } from '../../utils/fechaLima';
import ModalBase, { Aviso, claseInput, claseLabel, claseBotonPrimario, claseBotonSecundario } from '../ui/ModalBase';

/* ============================================================
   CONSTANTES Y UTILIDADES
   ============================================================ */
const SIN_TURNO_VAL = 'S/T';
const FRANCO = 'F';
const MAX_MOTIVO = 300;
const MIN_MOTIVO = 10; // el backend exige al menos 10 caracteres
const DIAS_SEMANA = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const SEMANA_INICIALES = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

const getDiaSemana = (anio, mes, dia) => {
  try {
    return DIAS_SEMANA[new Date(anio, mes - 1, dia).getDay()] || '';
  } catch {
    return '';
  }
};

const etiquetaTurno = (codigo) => (!codigo || codigo === SIN_TURNO_VAL ? FRANCO : codigo);
const horasDe = (codigo) => TURNO_MAP[etiquetaTurno(codigo)]?.horas || 0;
const sumaHoras = (lista, campo) => lista.reduce((acc, c) => acc + horasDe(c[campo]), 0);
const normalizar = (s) => (s || '').toLowerCase().trim();
const tamCodigo = (c = '') => (c.length >= 4 ? 'text-[10px]' : c.length === 3 ? 'text-[11px]' : 'text-[13px]');

/** Codigo de turno que corresponde al texto de una celda ('' si no se reconoce). */
const codigoDeTexto = (texto) => {
  const t = String(texto || '').trim();
  if (!t) return '';
  if (TURNO_MAP[t]) return t;
  if (NOMBRE_A_CODIGO[t]) return NOMBRE_A_CODIGO[t];
  const s = t.replace(/🥳|🎂/g, '').trim().toUpperCase();
  return s.includes('CUMPLEAÑOS') || s.includes('CUMPLEANOS') ? '🎂' : '';
};

/**
 * Texto que tiene la celda en la hoja, para que el backend verifique al
 * aprobar contra el texto real (aunque no sea un turno conocido).
 * Si el texto guardado ya no corresponde al turno en pantalla (edicion local
 * posterior), se usa el nombre del turno. null = sin dato (verificacion antigua).
 */
const textoActualCelda = (turnosTexto, empId, dia, codigo) => {
  const fila = turnosTexto?.[empId];
  if (!fila || fila[dia] === undefined) return null;
  const raw = String(fila[dia] || '').trim();
  if (raw.length > 200) return null; // limite del backend
  if (codigoDeTexto(raw) === (codigo || '')) return raw;
  return TURNO_MAP[codigo]?.nombre ?? null;
};

/** Clave unica por envio: si el mismo envio llega dos veces no se duplica. */
const nuevaClaveEnvio = () => {
  try {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  } catch { /* sin crypto */ }
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 14)}`;
};

/* ============================================================
   ELEMENTOS BASE
   ============================================================ */
/** Chip del turno con su color real (igual que en el rol y la bandeja). */
const TurnoChip = ({ codigo, tam = 'md', tachado = false }) => {
  const etiqueta = etiquetaTurno(codigo);
  const t = TURNO_MAP[etiqueta];
  const sz = tam === 'sm' ? 'min-w-[30px] h-6 px-1.5 text-[11px]' : 'min-w-[36px] h-8 px-2 text-[13px]';
  return (
    <span
      title={t?.nombre || etiqueta}
      className={`${sz} inline-flex items-center justify-center rounded-lg font-extrabold leading-none ${tachado ? 'opacity-55 line-through' : ''}`}
      style={t ? { backgroundColor: t.color, color: t.texto } : { backgroundColor: '#f1f5f9', color: '#64748b' }}
    >
      {etiqueta}
    </span>
  );
};

/** Pasos numerados: completados en verde y tocables para volver. */
const Pasos = ({ pasos, indiceActivo, onIr }) => (
  <ol className="flex items-center gap-2 px-4 sm:px-5 py-3 bg-white border-b border-slate-200" aria-label="Pasos">
    {pasos.map((p, i) => {
      const activo = i === indiceActivo;
      const hecho = i < indiceActivo;
      return (
        <li key={p.n} className="flex items-center gap-2 min-w-0 flex-1 last:flex-none">
          <button
            type="button"
            disabled={!hecho}
            onClick={() => hecho && onIr?.(p.n)}
            aria-current={activo ? 'step' : undefined}
            className="flex items-center gap-2 min-w-0 disabled:cursor-default"
          >
            <span
              className={`w-7 h-7 rounded-full grid place-items-center text-[12px] font-extrabold flex-shrink-0 transition ${activo || hecho ? 'text-white' : 'bg-slate-100 text-slate-400'}`}
              style={activo || hecho ? { backgroundColor: COLOR_PRIMARIO } : undefined}
            >
              {hecho ? <Check className="w-4 h-4" strokeWidth={3} /> : i + 1}
            </span>
            <span className={`truncate text-[13px] font-bold ${activo ? 'text-slate-900' : hecho ? 'text-emerald-700' : 'text-slate-400'}`}>{p.l}</span>
          </button>
          {i < pasos.length - 1 && <span className={`h-0.5 flex-1 min-w-[12px] rounded-full ${hecho ? 'bg-emerald-400' : 'bg-slate-200'}`} aria-hidden="true" />}
        </li>
      );
    })}
  </ol>
);

const Seccion = ({ numero, titulo, detalle, children }) => (
  <section>
    <div className="mb-2 flex items-center justify-between gap-2">
      <h4 className="flex items-center gap-2 text-[13px] font-bold text-slate-800">
        {numero && (
          <span className="w-6 h-6 rounded-full grid place-items-center text-[11px] font-extrabold text-white flex-shrink-0" style={{ backgroundColor: COLOR_PRIMARIO }}>{numero}</span>
        )}
        {titulo}
      </h4>
      {detalle && <span className="truncate text-[12px] font-semibold text-slate-500">{detalle}</span>}
    </div>
    {children}
  </section>
);

/* ============================================================
   CALENDARIO — celdas con el color del turno (como "Mi rol")
   ============================================================ */
const CalendarioSeleccion = ({ anio, mes, turnosMap, cambios, estadoDia, seleccionado, onSelect }) => {
  const total = new Date(anio, mes, 0).getDate();
  const offset = (new Date(anio, mes - 1, 1).getDay() + 6) % 7;
  const celdas = [...Array(offset).fill(null), ...Array.from({ length: total }, (_, i) => i + 1)];

  return (
    <div>
      <div className="mb-1 grid grid-cols-7 gap-1">
        {SEMANA_INICIALES.map((s, i) => (
          <span key={s} className={`text-center text-[10px] font-bold uppercase ${i >= 5 ? 'text-rose-400' : 'text-slate-400'}`}>{s}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1" role="group" aria-label="Días del mes">
        {celdas.map((d, i) => {
          if (d === null) return <span key={`v${i}`} />;
          const estado = estadoDia(d);
          const cambio = cambios.find((c) => c.dia === d);
          const original = turnosMap?.[d] || '';
          const codigo = etiquetaTurno(cambio ? cambio.turnoNuevo : original);
          const t = TURNO_MAP[codigo];
          const sel = seleccionado === d;
          const bloqueado = estado !== 'futuro' || !!cambio;
          return (
            <button
              key={d}
              type="button"
              disabled={bloqueado}
              aria-pressed={sel}
              aria-label={`${getDiaSemana(anio, mes, d)} ${d}, turno ${t?.nombre || codigo}${cambio ? ' (cambio agregado)' : ''}${estado !== 'futuro' ? ' (no disponible)' : ''}`}
              onClick={() => onSelect(d)}
              className={`relative h-12 rounded-xl flex flex-col items-center justify-center transition active:scale-95 disabled:active:scale-100 disabled:cursor-not-allowed
                ${sel ? 'ring-2 ring-offset-1 ring-emerald-600 z-[1]' : ''}
                ${estado !== 'futuro' && !cambio ? 'opacity-35' : ''}`}
              style={{ backgroundColor: t ? t.color : '#f8fafc' }}
            >
              <span className="text-[10px] font-bold leading-none" style={{ color: t ? t.texto : '#64748b', opacity: 0.75 }}>{d}</span>
              <span className={`mt-0.5 font-extrabold leading-tight ${tamCodigo(codigo)}`} style={{ color: t ? t.texto : '#94a3b8' }}>{codigo}</span>
              {cambio && <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white" aria-hidden="true" />}
              {estado === 'hoy' && <span className="absolute bottom-1 w-1 h-1 rounded-full bg-emerald-600" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" /> cambio agregado</span>
        <span>Solo días posteriores a hoy</span>
      </p>
    </div>
  );
};

/* ============================================================
   SELECTOR DE TURNO — chips con color, con busqueda
   ============================================================ */
/**
 * Contraido de inicio: la lista completa de turnos ocupaba tanto que tapaba
 * el boton "Agregar cambio". Se despliega al tocarla y se pliega al elegir.
 */
const SelectorTurno = ({ value, onChange, abierto, setAbierto }) => {
  const [q, setQ] = useState('');
  const lista = useMemo(() => {
    const t = q.trim().toUpperCase();
    const todos = TURNOS.map(x => TURNO_MAP[x.codigo] || x);
    return t ? todos.filter(x => x.codigo.toUpperCase().includes(t) || x.nombre.toUpperCase().includes(t)) : todos;
  }, [q]);
  const elegido = value ? TURNO_MAP[value] : null;

  if (!abierto) {
    return (
      <button
        type="button"
        onClick={() => setAbierto(true)}
        aria-expanded="false"
        className="flex w-full min-h-[48px] items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left transition hover:bg-slate-50 active:scale-[0.99]"
      >
        {elegido ? (
          <>
            <span className={`min-w-[36px] h-7 px-1.5 grid place-items-center rounded-lg font-extrabold flex-shrink-0 ${tamCodigo(elegido.codigo)}`} style={{ backgroundColor: elegido.color, color: elegido.texto }}>
              {elegido.codigo}
            </span>
            <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-800">{elegido.nombre}</span>
            <span className="text-[12px] font-bold text-emerald-700 flex-shrink-0">Cambiar</span>
          </>
        ) : (
          <>
            <Search className="h-4 w-4 text-slate-400 flex-shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 text-[13px] text-slate-500">Toque para ver la lista de turnos</span>
          </>
        )}
        <ChevronDown className="h-4 w-4 text-slate-400 flex-shrink-0" aria-hidden="true" />
      </button>
    );
  }

  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="search" value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar turno (ej. noche, franco, 12)"
            aria-label="Buscar turno"
            className={`${claseInput} !h-11 pl-9`}
          />
        </div>
        <button
          type="button"
          onClick={() => { setAbierto(false); setQ(''); }}
          aria-label="Contraer lista de turnos"
          title="Contraer lista"
          className="w-11 h-11 grid place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 flex-shrink-0"
        >
          <ChevronUp className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div role="radiogroup" aria-label="Nuevo turno" className="grid max-h-[240px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
        {lista.map((t) => {
          const activo = value === t.codigo;
          return (
            <button
              key={t.codigo}
              type="button"
              role="radio"
              aria-checked={activo}
              onClick={() => { onChange(t.codigo); setAbierto(false); setQ(''); }}
              className={`flex min-h-[44px] items-center gap-2 rounded-xl border px-2 py-1.5 text-left transition active:scale-[0.98] ${activo ? 'border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
            >
              <span className={`min-w-[36px] h-7 px-1.5 grid place-items-center rounded-lg font-extrabold flex-shrink-0 ${tamCodigo(t.codigo)}`} style={{ backgroundColor: t.color, color: t.texto }}>
                {t.codigo}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] font-semibold leading-tight text-slate-800">{t.nombre}</span>
                {t.horas > 0 && <span className="block text-[11px] text-slate-500 leading-tight">{t.horas} h</span>}
              </span>
              {activo && <Check className="h-4 w-4 flex-shrink-0 text-emerald-700" aria-hidden="true" />}
            </button>
          );
        })}
        {!lista.length && <p className="col-span-2 py-6 text-center text-[13px] text-slate-500">No hay turnos con ese nombre.</p>}
      </div>
    </div>
  );
};

/* ============================================================
   FILA DE CAMBIO
   ============================================================ */
const CambioRow = ({ cambio, anio, mes, onDelete }) => (
  <li className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2">
    <div className="w-12 flex-shrink-0 text-center leading-tight">
      <p className="text-[18px] font-extrabold tabular-nums text-slate-900">{cambio.dia}</p>
      <p className="text-[11px] font-semibold uppercase text-slate-400">{getDiaSemana(anio, mes, cambio.dia)}</p>
    </div>
    <div className="flex items-center gap-1.5">
      <TurnoChip codigo={cambio.turnoActual} tam="sm" tachado />
      <ArrowRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
      <TurnoChip codigo={cambio.turnoNuevo} tam="sm" />
    </div>
    <span className="min-w-0 flex-1 truncate text-[12px] text-slate-600">{TURNO_MAP[cambio.turnoNuevo]?.nombre}</span>
    {onDelete && (
      <button
        type="button"
        onClick={onDelete}
        aria-label={`Quitar cambio del día ${cambio.dia}`}
        title="Quitar este cambio"
        className="w-9 h-9 grid place-items-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 active:bg-red-100 flex-shrink-0"
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>
    )}
  </li>
);

/* ============================================================
   EDITOR DE CAMBIOS (dia -> turno -> agregar)
   ============================================================ */
const EditorCambios = ({
  turnosMap, cambios, estadoDia, anio, mes, onAgregar, onEliminar, pendienteRef = null, tituloLista,
}) => {
  const [diaSel, setDiaSel] = useState(null);
  const [turnoSel, setTurnoSel] = useState('');
  const [listaAbierta, setListaAbierta] = useState(false);
  const [errorLocal, setErrorLocal] = useState('');

  // Seleccion aun no agregada: el padre la lee al pulsar "Continuar" (en el
  // celular muchos eligen dia y turno y pasan directo sin tocar "Agregar").
  useEffect(() => {
    if (!pendienteRef) return undefined;
    pendienteRef.current = { dia: diaSel, turnoNuevo: turnoSel };
    return undefined;
  }, [pendienteRef, diaSel, turnoSel]);
  useEffect(() => () => { if (pendienteRef) pendienteRef.current = null; }, [pendienteRef]);

  const agregar = () => {
    const msg = onAgregar({ dia: diaSel, turnoNuevo: turnoSel });
    if (msg) { setErrorLocal(msg); return; }
    setDiaSel(null); setTurnoSel(''); setErrorLocal('');
  };

  const actual = diaSel ? turnosMap?.[diaSel] : null;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <Seccion numero="1" titulo="Toque el día" detalle={`${MESES[(mes || 1) - 1]} ${anio}`}>
            <CalendarioSeleccion
              anio={anio} mes={mes} turnosMap={turnosMap} cambios={cambios}
              estadoDia={estadoDia} seleccionado={diaSel}
              onSelect={(d) => { setDiaSel(d === diaSel ? null : d); setErrorLocal(''); }}
            />
          </Seccion>
          <Seccion numero="2" titulo="Elija el nuevo turno">
            <SelectorTurno value={turnoSel} onChange={(t) => { setTurnoSel(t); setErrorLocal(''); }}
              abierto={listaAbierta} setAbierto={setListaAbierta} />
          </Seccion>
        </div>

        {errorLocal && <div className="mt-3"><Aviso tipo="error">{errorLocal}</Aviso></div>}

        {/* 3. Vista previa + agregar */}
        <div className="mt-4 flex flex-col gap-3 rounded-xl bg-slate-50 p-3 sm:flex-row sm:items-center">
          <div className="flex min-h-[32px] flex-1 items-center gap-2 text-[13px] text-slate-600">
            {diaSel ? (
              <>
                <span className="font-bold text-slate-800">{getDiaSemana(anio, mes, diaSel)} {diaSel}:</span>
                <TurnoChip codigo={actual} tam="sm" tachado={!!turnoSel} />
                {turnoSel && (<><ArrowRight className="h-4 w-4 text-slate-400" aria-hidden="true" /><TurnoChip codigo={turnoSel} tam="sm" /></>)}
                {!turnoSel && <span className="text-slate-500">elija el nuevo turno</span>}
              </>
            ) : (
              <span>Toque un día del calendario y luego el nuevo turno.</span>
            )}
          </div>
          <button
            type="button"
            onClick={agregar}
            disabled={!diaSel || !turnoSel}
            className={`${claseBotonPrimario} sm:w-auto`}
            style={{ backgroundColor: COLOR_PRIMARIO }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Agregar cambio
          </button>
        </div>
      </div>

      {cambios.length > 0 && (
        <Seccion titulo={`${tituloLista} (${cambios.length})`}>
          <ul className="space-y-1.5">
            {cambios.map((c, i) => (
              <CambioRow key={c.dia} cambio={c} anio={anio} mes={mes} onDelete={() => onEliminar(i)} />
            ))}
          </ul>
        </Seccion>
      )}
    </div>
  );
};

/* ============================================================
   BUSCADOR DE COMPANERO (resultados en la misma ventana)
   ============================================================ */
const BuscadorCompanero = ({ busqueda, setBusqueda, resultados, onSelect }) => {
  const inputRef = useRef(null);
  const [activo, setActivo] = useState(0);
  useEffect(() => { setActivo(0); inputRef.current?.focus(); }, []);
  useEffect(() => { setActivo(0); }, [busqueda]);

  const onKeyDown = (e) => {
    if (!resultados.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActivo((i) => (i + 1) % resultados.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActivo((i) => (i - 1 + resultados.length) % resultados.length); }
    else if (e.key === 'Enter') { e.preventDefault(); onSelect(resultados[activo]); }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-sm">
      <label htmlFor="buscar-companero" className={claseLabel}>Buscar compañero de su área</label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input
          id="buscar-companero"
          ref={inputRef}
          type="search"
          autoComplete="off"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Nombre o DNI (mínimo 2 letras)"
          className={`${claseInput} pl-10 pr-10`}
        />
        {busqueda && (
          <button type="button" aria-label="Limpiar búsqueda" onClick={() => { setBusqueda(''); inputRef.current?.focus(); }}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 grid place-items-center text-slate-400">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {busqueda.length >= 2 && (
        resultados.length === 0 ? (
          <p className="mt-3 rounded-xl bg-slate-50 p-4 text-center text-[13px] text-slate-500">No hay coincidencias en su área. Pruebe con otro nombre o DNI.</p>
        ) : (
          <ul role="listbox" aria-label="Compañeros" className="mt-2 max-h-72 space-y-1 overflow-y-auto">
            {resultados.map((p, i) => (
              <li key={p.id} role="option" aria-selected={i === activo}>
                <button
                  type="button"
                  onMouseEnter={() => setActivo(i)}
                  onClick={() => onSelect(p)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${i === activo ? 'bg-emerald-50' : 'hover:bg-slate-50'}`}
                >
                  <span className="w-9 h-9 rounded-full grid place-items-center bg-sky-50 text-sky-700 flex-shrink-0"><User className="h-4 w-4" aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-bold text-slate-800">{p.nombre}</span>
                    <span className="block truncate text-[12px] text-slate-500">{[p.grado, p.dni].filter(Boolean).join(' · ') || 'Sin DNI'}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-slate-300" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )
      )}
    </div>
  );
};

/* ============================================================
   RESUMEN POR PERSONA
   ============================================================ */
const PersonaResumen = ({ nombre, dni, area, cambios, anio, mes, companero = false }) => {
  const delta = sumaHoras(cambios, 'turnoNuevo') - sumaHoras(cambios, 'turnoActual');
  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center gap-3 border-b border-slate-100 px-3.5 py-3">
        <span className={`w-10 h-10 rounded-xl grid place-items-center flex-shrink-0 ${companero ? 'bg-sky-50 text-sky-700' : 'bg-emerald-50 text-emerald-700'}`}>
          {companero ? <Users className="h-5 w-5" aria-hidden="true" /> : <User className="h-5 w-5" aria-hidden="true" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-bold text-slate-900">{nombre}</p>
          <p className="truncate text-[12px] text-slate-500">{[dni, area].filter(Boolean).join(' · ') || 'Sin datos adicionales'}</p>
        </div>
        <span
          title="Diferencia de horas respecto a su horario actual"
          className={`rounded-lg px-2 py-1 text-[12px] font-bold tabular-nums ${delta === 0 ? 'bg-slate-100 text-slate-600' : delta > 0 ? 'bg-amber-50 text-amber-800' : 'bg-sky-50 text-sky-800'}`}
        >
          {delta > 0 ? '+' : ''}{delta} h
        </span>
      </div>
      <ul className="space-y-1.5 p-2.5">
        {cambios.map((c) => <CambioRow key={c.dia} cambio={c} anio={anio} mes={mes} />)}
      </ul>
    </div>
  );
};

/* ============================================================
   COMPONENTE PRINCIPAL
   ============================================================ */
const SolicitudesCambioTurno = ({
  isOpen, onClose, onEnviado = null,
  mes = 0,
  anio = ahoraLima().getFullYear(),
  hoja = '',
  area = '',
  personal = [],
  // Lista amplia para buscar compañero: el usuario comun solo recibe su
  // propia fila en `personal` y por eso no encontraba a nadie.
  companeros = null,
  // Texto crudo de cada celda: { [empId]: { [dia]: 'MAÑANA' } }.
  turnosTexto = null,
  turnosMap = {},
  userName = '',
  // eslint-disable-next-line no-unused-vars
  onCambioAplicado = null,
}) => {
  const turnos = useMemo(() => {
    if (!personal || !personal.length) return [];
    return personal.map((p) => ({ ...p, turnos: turnosMap[p.id] || {} }));
  }, [personal, turnosMap]);

  const candidatosComp = useMemo(() => {
    const base = companeros && companeros.length ? companeros : personal;
    return (base || []).map((p) => ({ ...p, turnos: turnosMap[p.id] || {} }));
  }, [companeros, personal, turnosMap]);

  const [modo, setModo] = useState(null);
  const [paso, setPaso] = useState(0);
  const [cambios, setCambios] = useState([]);
  const [companero, setCompanero] = useState(null);
  const [cambiosCompanero, setCambiosCompanero] = useState([]);
  const [motivo, setMotivo] = useState('');
  const [pormenores, setPormenores] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const [busquedaComp, setBusquedaComp] = useState('');

  const inicioRef = useRef(null);
  const pendienteMioRef = useRef(null);
  const pendienteCompRef = useRef(null);
  const claveEnvioRef = useRef(nuevaClaveEnvio());

  /* ---------- fechas ---------- */
  const hoy = useMemo(() => ahoraLima(), []);

  const estadoDia = useCallback((d) => {
    const y = hoy.getFullYear();
    const m = hoy.getMonth() + 1;
    if (anio > y || (anio === y && mes > m)) return 'futuro';
    if (anio < y || (anio === y && mes < m)) return 'pasado';
    if (d < hoy.getDate()) return 'pasado';
    return d === hoy.getDate() ? 'hoy' : 'futuro';
  }, [hoy, anio, mes]);

  /* ---------- usuario ---------- */
  const storedUser = useMemo(() => {
    try { return JSON.parse(localStorage.getItem('ocr_user_data') || '{}'); } catch { return {}; }
  }, []);

  // Fila propia en el rol: primero por DNI (es el usuario de ingreso, no
  // cambia); si no hay coincidencia, por nombre. Antes solo por nombre: una
  // diferencia minima en el nombre dejaba la solicitud sin fila.
  const miPersonal = useMemo(() => {
    if (!turnos.length) return null;
    const dni = String(storedUser.dni || storedUser.usuario || '').trim();
    const pool = [...turnos, ...candidatosComp];
    if (dni) {
      const porDni = pool.find((t) => mismoDni(t.dni, dni));
      if (porDni) return { ...porDni, turnos: turnosMap[porDni.id] || porDni.turnos || {} };
    }
    // Sin coincidencia por DNI: por nombre, pero nunca una fila con OTRO DNI
    // (seria un homonimo). Misma regla que los paneles (rolMes.esFilaPropia).
    const cuenta = { ...storedUser, nombre: storedUser.nombre || userName };
    return turnos.find((t) => esFilaPropia(t, cuenta)) || null;
  }, [turnos, candidatosComp, turnosMap, userName, storedUser]);

  const misTurnos = miPersonal?.turnos || {};

  /* ---------- reset al abrir ---------- */
  useEffect(() => {
    if (!isOpen) return;
    setModo(null); setPaso(0); setCambios([]); setCompanero(null); setCambiosCompanero([]);
    setMotivo(''); setPormenores(''); setError(''); setBusquedaComp('');
    setEnviando(false);
    claveEnvioRef.current = nuevaClaveEnvio();
  }, [isOpen]);

  // Al cambiar de paso, volver arriba (la ventana estandar maneja Escape,
  // el fondo y el bloqueo de scroll de la pagina).
  useEffect(() => { inicioRef.current?.scrollIntoView?.({ block: 'start' }); }, [paso]);

  if (!isOpen) return null;

  /* ---------- acciones ---------- */
  const resultadosComp = (() => {
    const q = busquedaComp;
    if (!q || q.length < 2) return [];
    // Solo compañeros de la misma area (la cadena de aprobacion es del area).
    const miArea = normalizar(miPersonal?.area);
    return candidatosComp
      .filter((t) => (normalizar(t.nombre).includes(normalizar(q)) || t.dni?.includes(q))
        && t.id !== miPersonal?.id
        && (!miArea || normalizar(t.area) === miArea))
      .slice(0, 10);
  })();

  const validarCambio = (lista, { dia, turnoNuevo }, mapaTurnos) => {
    if (!dia) return 'Elija un día en el paso 1.';
    if (!turnoNuevo) return 'Elija el nuevo turno en el paso 2.';
    if (lista.some((c) => c.dia === dia)) return 'Ya agregó un cambio para ese día. Quítelo primero si quiere modificarlo.';
    if (etiquetaTurno(mapaTurnos?.[dia]) === turnoNuevo) return 'El turno elegido es igual al turno actual de ese día.';
    return null;
  };

  const agregarMio = (datos) => {
    const msg = validarCambio(cambios, datos, misTurnos);
    if (msg) return msg;
    setCambios((prev) => [...prev, {
      dia: datos.dia,
      turnoActual: misTurnos[datos.dia] || SIN_TURNO_VAL,
      turnoActualNombre: textoActualCelda(turnosTexto, miPersonal?.id, datos.dia, misTurnos[datos.dia]),
      turnoNuevo: datos.turnoNuevo,
    }]);
    setError('');
    return null;
  };

  const agregarCompanero = (datos) => {
    if (!companero) return 'Primero seleccione al compañero.';
    const mapa = companero.turnos || {};
    const msg = validarCambio(cambiosCompanero, datos, mapa);
    if (msg) return msg;
    setCambiosCompanero((prev) => [...prev, {
      dia: datos.dia,
      turnoActual: mapa[datos.dia] || SIN_TURNO_VAL,
      turnoActualNombre: textoActualCelda(turnosTexto, companero.id, datos.dia, mapa[datos.dia]),
      turnoNuevo: datos.turnoNuevo,
    }]);
    setError('');
    return null;
  };

  const ordenar = (lista) => [...lista].sort((a, b) => a.dia - b.dia);

  const seleccionarModo = (m) => { setModo(m); setPaso(1); setError(''); };

  /**
   * Agrega la seleccion pendiente (dia + turno elegidos sin pulsar "Agregar").
   * Devuelve { error } si no se puede, o { agregados } (0 o 1).
   */
  const agregarPendiente = (ref, agregarFn) => {
    const p = ref.current;
    if (!p || (!p.dia && !p.turnoNuevo)) return { agregados: 0 };
    if (!p.dia) return { error: 'Eligió un turno pero falta el día. Toque un día del calendario y pulse "Agregar cambio".' };
    if (!p.turnoNuevo) return { error: `Eligió el día ${p.dia} pero falta el nuevo turno. Elíjalo y pulse "Agregar cambio".` };
    const msg = agregarFn(p);
    return msg ? { error: msg } : { agregados: 1 };
  };

  const siguiente = () => {
    if (paso === 1) {
      const r = agregarPendiente(pendienteMioRef, agregarMio);
      if (r.error) { setError(r.error); return; }
      if (!cambios.length && !r.agregados) {
        setError('Elija un día, luego el nuevo turno y pulse "Agregar cambio" para continuar.');
        return;
      }
      setError(''); setPaso(modo === 'COLEGA' ? 2 : 3);
    } else if (paso === 2) {
      if (!companero) { setError('Seleccione al compañero con quien hará el intercambio.'); return; }
      const r = agregarPendiente(pendienteCompRef, agregarCompanero);
      if (r.error) { setError(r.error); return; }
      if (!cambiosCompanero.length && !r.agregados) {
        setError('Elija un día y el turno que asumirá su compañero, y pulse "Agregar cambio".');
        return;
      }
      setError(''); setPaso(3);
    }
  };

  const atras = () => {
    setError('');
    if (paso === 3) setPaso(modo === 'COLEGA' ? 2 : 1);
    else if (paso === 2) setPaso(1);
    else if (paso === 1) { setModo(null); setPaso(0); }
  };

  const irAPaso = (n) => {
    if (n === 1 && paso > 1) setPaso(1);
    else if (n === 2 && paso === 3 && modo === 'COLEGA') setPaso(2);
  };

  const mapaCambio = (c) => ({
    dia: c.dia,
    turno_actual: c.turnoActual,
    turno_nuevo: c.turnoNuevo,
    turno_nuevo_nombre: TURNO_MAP[c.turnoNuevo]?.nombre || c.turnoNuevo,
    turno_actual_nombre: c.turnoActualNombre ?? null,
  });

  const enviar = async () => {
    if (!cambios.length) { setError('Agregue al menos un cambio antes de enviar.'); return; }
    if (!motivo.trim()) { setError('Escriba el motivo del cambio. Es obligatorio.'); return; }
    if (motivo.trim().length < MIN_MOTIVO) { setError(`El motivo debe tener al menos ${MIN_MOTIVO} caracteres.`); return; }

    setEnviando(true); setError('');

    const participantes = [{
      nombre: miPersonal?.nombre || userName,
      dni: miPersonal?.dni || '',
      area: miPersonal?.area || area,
      fila: miPersonal?.fila || 0,
      cambios: cambios.map(mapaCambio),
    }];

    if (modo === 'COLEGA' && companero && cambiosCompanero.length) {
      participantes.push({
        nombre: companero.nombre,
        dni: companero.dni,
        area: companero.area || '',
        fila: companero.fila || 0,
        cambios: cambiosCompanero.map(mapaCambio),
      });
    }

    try {
      await solicitudesService.crearSolicitud({
        tipo_cambio: modo === 'COLEGA' ? 'INTERCAMBIO CON COMPAÑERO' : 'CAMBIO INDIVIDUAL',
        participantes,
        motivo: motivo.trim(),
        pormenores: pormenores.trim(),
        hoja: hoja || hojaDelMesActual(),
        mes,
        anio,
        // Misma clave en cada reintento de ESTE envio: el backend no duplica.
        id_cliente: claveEnvioRef.current,
      });
      claveEnvioRef.current = nuevaClaveEnvio();
      setEnviando(false);
      onEnviado?.();
      onClose?.();
    } catch (e) {
      setEnviando(false);
      const msg = e?.message || 'No se pudo enviar la solicitud. Revise su conexión e inténtelo de nuevo.';
      // Sin respuesta del servidor: pudo haberse guardado igual. Reenviar es
      // seguro (misma clave, no se duplica), pero conviene avisarlo.
      setError(/no responde|conexi/i.test(msg)
        ? `${msg} Es posible que la solicitud sí se haya registrado: revise "Mis solicitudes". Si vuelve a enviarla no se duplicará.`
        : msg);
    }
  };

  /* ---------- pasos ---------- */
  const pasos = modo === 'COLEGA'
    ? [{ n: 1, l: 'Mis cambios' }, { n: 2, l: 'Compañero' }, { n: 3, l: 'Enviar' }]
    : [{ n: 1, l: 'Mis cambios' }, { n: 3, l: 'Enviar' }];
  const pasoIdx = modo === 'COLEGA' ? paso - 1 : (paso === 1 ? 0 : 1);
  const esUltimo = paso === 3;
  const nombreMio = miPersonal?.nombre || userName;

  /* ---------- vistas ---------- */
  const vistaModo = (
    <div className="mx-auto max-w-lg space-y-3 py-2">
      <div className="text-center">
        <h3 className="text-[17px] font-extrabold text-slate-900">¿Qué tipo de cambio necesita?</h3>
        <p className="mt-1 text-[13px] text-slate-500">Elija una opción para comenzar.</p>
      </div>
      {[
        { id: 'INDIVIDUAL', t: 'Cambio individual', d: 'Modifico solo mis propios turnos. Pasa directo por el conducto regular.', Icon: UserCheck, cls: 'bg-emerald-50 text-emerald-700' },
        { id: 'COLEGA', t: 'Intercambio con un compañero', d: 'Cambio turnos con otra persona de mi área. Primero él o ella debe aceptar.', Icon: UserPlus, cls: 'bg-sky-50 text-sky-700' },
      ].map(({ id, t, d, Icon, cls }) => (
        <button
          key={id}
          type="button"
          onClick={() => seleccionarModo(id)}
          className="group flex w-full items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-emerald-300 hover:shadow active:scale-[0.99]"
        >
          <span className={`w-12 h-12 rounded-2xl grid place-items-center flex-shrink-0 ${cls}`}>
            <Icon className="h-6 w-6" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-bold text-slate-900">{t}</span>
            <span className="mt-0.5 block text-[13px] leading-snug text-slate-500">{d}</span>
          </span>
          <ChevronRight className="h-5 w-5 flex-shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-emerald-600" aria-hidden="true" />
        </button>
      ))}
      <p className="flex items-start gap-1.5 px-1 pt-1 text-[12px] text-slate-500">
        <Info className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
        El cambio se pide al menos un día antes del turno y se aplica al rol cuando lo aprueba el último nivel.
      </p>
    </div>
  );

  const vistaMisCambios = (
    <EditorCambios
      tituloLista="Cambios que solicitará"
      turnosMap={misTurnos}
      cambios={cambios}
      estadoDia={estadoDia}
      anio={anio}
      mes={mes}
      onAgregar={agregarMio}
      pendienteRef={pendienteMioRef}
      onEliminar={(i) => setCambios((prev) => prev.filter((_, j) => j !== i))}
    />
  );

  const vistaCompanero = companero ? (
    <div className="space-y-4">
      <div className="flex items-center gap-3 rounded-2xl border border-sky-200 bg-sky-50/60 p-3.5">
        <span className="w-10 h-10 rounded-xl grid place-items-center bg-white text-sky-700 flex-shrink-0"><Users className="h-5 w-5" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-wide text-sky-700">Intercambio con</p>
          <p className="truncate text-[15px] font-bold text-slate-900">{companero.nombre}</p>
          <p className="truncate text-[12px] text-slate-500">{[companero.grado, companero.dni].filter(Boolean).join(' · ')}</p>
        </div>
        <button
          type="button"
          onClick={() => { setCompanero(null); setCambiosCompanero([]); setError(''); }}
          className="h-9 px-3 rounded-xl border border-sky-200 bg-white text-[13px] font-bold text-sky-800 hover:bg-sky-50 flex-shrink-0"
        >
          Cambiar
        </button>
      </div>
      <p className="px-1 text-[13px] text-slate-600">Indique qué días y turnos asumirá <strong>{companero.nombre}</strong>.</p>
      <EditorCambios
        tituloLista="Cambios del compañero"
        turnosMap={companero.turnos || {}}
        cambios={cambiosCompanero}
        estadoDia={estadoDia}
        anio={anio}
        mes={mes}
        onAgregar={agregarCompanero}
        pendienteRef={pendienteCompRef}
        onEliminar={(i) => setCambiosCompanero((prev) => prev.filter((_, j) => j !== i))}
      />
    </div>
  ) : (
    <BuscadorCompanero
      busqueda={busquedaComp}
      setBusqueda={setBusquedaComp}
      resultados={resultadosComp}
      onSelect={(p) => { setCompanero(p); setCambiosCompanero([]); setBusquedaComp(''); setError(''); }}
    />
  );

  const horasMias = sumaHoras(cambios, 'turnoNuevo') - sumaHoras(cambios, 'turnoActual');
  const horasComp = sumaHoras(cambiosCompanero, 'turnoNuevo') - sumaHoras(cambiosCompanero, 'turnoActual');
  const desbalanceado = modo === 'COLEGA' && cambiosCompanero.length > 0 && horasMias + horasComp !== 0;

  const vistaResumen = (
    <div className="space-y-4">
      <Aviso tipo="ok">
        {modo === 'COLEGA'
          ? `Primero ${companero?.nombre || 'su compañero'} debe aceptar el intercambio desde su cuenta; luego pasa por el conducto regular (Jefe de Área → Departamento → División → Dirección), que firma cada decisión. Con la aprobación de Dirección el cambio queda aplicado en el rol.`
          : 'Pasará por el conducto regular (Jefe de Área → Departamento → División → Dirección), que firma cada decisión. Con la aprobación de Dirección el cambio queda aplicado en el rol.'}
      </Aviso>

      <PersonaResumen nombre={nombreMio} dni={miPersonal?.dni} area={miPersonal?.area || area} cambios={ordenar(cambios)} anio={anio} mes={mes} />

      {modo === 'COLEGA' && companero && cambiosCompanero.length > 0 && (
        <PersonaResumen nombre={companero.nombre} dni={companero.dni} area={companero.area} cambios={ordenar(cambiosCompanero)} anio={anio} mes={mes} companero />
      )}

      {desbalanceado && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[13px] text-amber-900">
          <Scale className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
          <span>Las horas del intercambio no están equilibradas ({horasMias > 0 ? '+' : ''}{horasMias} h para usted y {horasComp > 0 ? '+' : ''}{horasComp} h para su compañero). Puede enviarla igual, pero su jefe podría pedirle ajustes.</span>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-sm space-y-4">
        <div>
          <div className="mb-1.5 flex items-baseline justify-between gap-2">
            <label htmlFor="motivo" className={claseLabel}>Motivo del cambio *</label>
            <span className={`text-[11px] tabular-nums ${motivo.length >= MAX_MOTIVO ? 'text-red-600' : motivo.trim().length >= MIN_MOTIVO ? 'text-emerald-700' : 'text-slate-400'}`}>
              {motivo.length}/{MAX_MOTIVO}
            </span>
          </div>
          <textarea
            id="motivo"
            value={motivo}
            maxLength={MAX_MOTIVO}
            onChange={(e) => setMotivo(e.target.value)}
            rows={3}
            aria-required="true"
            placeholder="Ej.: cita médica, trámite personal, viaje familiar…"
            className={`${claseInput} !h-auto py-2.5 resize-none`}
          />
          <p className="mt-1 text-[12px] text-slate-500">Obligatorio, mínimo {MIN_MOTIVO} caracteres.</p>
        </div>
        <div>
          <label htmlFor="pormenores" className={claseLabel}>Pormenores <span className="normal-case font-medium text-slate-400">(opcional)</span></label>
          <textarea
            id="pormenores"
            value={pormenores}
            onChange={(e) => setPormenores(e.target.value)}
            rows={2}
            placeholder="N° de documento, referencia u otros datos que ayuden a la aprobación"
            className={`${claseInput} !h-auto py-2.5 resize-none`}
          />
        </div>
      </div>
    </div>
  );

  /* ---------- render ---------- */
  const pie = (
    <div className="space-y-2.5">
      {/* Error fijo sobre los botones: dentro del scroll quedaba fuera de
          la vista en el celular y parecia que "Continuar" no hacia nada. */}
      {error && <Aviso tipo="error">{error}</Aviso>}
      <div className="flex gap-2">
        {paso === 0 ? (
          <button type="button" onClick={onClose} className={`${claseBotonSecundario} flex-1 sm:flex-none`}>Cancelar</button>
        ) : (
          <button type="button" onClick={atras} disabled={enviando} className={`${claseBotonSecundario} flex-1 sm:flex-none`}>
            <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Volver
          </button>
        )}
        {paso > 0 && !esUltimo && (
          <button type="button" onClick={siguiente} className={`${claseBotonPrimario} flex-[2] sm:flex-none sm:ml-auto`} style={{ backgroundColor: COLOR_PRIMARIO }}>
            Continuar <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        {esUltimo && (
          <button type="button" onClick={enviar} disabled={enviando || !motivo.trim()} className={`${claseBotonPrimario} flex-[2] sm:flex-none sm:ml-auto`} style={{ backgroundColor: COLOR_PRIMARIO }}>
            {enviando
              ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Enviando…</>
              : <><Send className="h-4 w-4" aria-hidden="true" /> Enviar solicitud</>}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <ModalBase
      onClose={onClose}
      bloqueado={enviando}
      titulo="Solicitud de cambio de turno"
      subtitulo={`${MESES[(mes || 1) - 1]} ${anio}${nombreMio ? ` · ${nombreMio}` : ''}`}
      icono={GitCompare}
      ancho="sm:max-w-3xl"
      pantallaCompleta
      z="z-[300]"
      cuerpoClassName="p-0"
      fondoCuerpo="bg-slate-50"
      pie={pie}
    >
      <div ref={inicioRef} />
      {modo && <Pasos pasos={pasos} indiceActivo={pasoIdx} onIr={irAPaso} />}
      <div className="p-3.5 sm:p-5">
        {paso === 0 && vistaModo}
        {paso === 1 && vistaMisCambios}
        {paso === 2 && modo === 'COLEGA' && vistaCompanero}
        {paso === 3 && vistaResumen}
      </div>
      {paso === 1 && (
        <p className="flex items-center justify-center gap-1.5 pb-4 text-[12px] text-slate-400">
          <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" /> Puede agregar varios días antes de continuar
        </p>
      )}
    </ModalBase>
  );
};

export default SolicitudesCambioTurno;
