// src/components/ocr/PanelControlAdmin.jsx
// CONTROL DE AREAS (admin): bloquear / desbloquear la edicion del rol de cada
// area para un mes. El admin elige el mes del panel (no impone el mes a los
// demas usuarios).
//
// Lo que se ve es SIEMPRE lo que quedo guardado en la hoja ESTADOS: si una
// escritura falla se revierte y se avisa, y los lotes releen la hoja al final.
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Shield, Lock, Unlock, RefreshCw, Loader2, X, Search, CheckCircle2, AlertTriangle,
  CalendarDays, ChevronLeft, ChevronRight, Info,
} from 'lucide-react';
import {
  hojaDelMesActual, postToAppsScript, colorUsuario, etiquetaHoja, leerEstadosDelMes, areaBloqueadaEn,
  MESES, parseHoja, soloHojasMes, aniosDeHojas, nombreHoja, hojaVecina, getSheetMetadata,
} from './constantes';
import apiClient from './services/apiClient';
import ModalBase, { claseInput } from '../ui/ModalBase';

const STORAGE_KEY = 'ocr_estados_areas';
const MESES_CORTOS = MESES.map(m => m.slice(0, 3));

// "Mes actual", "Mes pasado", "Proximo mes"... para no confundir el mes elegido.
const relacionConHoy = (hoja) => {
  const p = parseHoja(hoja);
  const hoy = parseHoja(hojaDelMesActual());
  if (!p || !hoy) return null;
  const dif = (p.anio * 12 + p.mes) - (hoy.anio * 12 + hoy.mes);
  if (dif === 0) return { texto: 'Mes actual', cls: 'bg-emerald-100 text-emerald-700' };
  if (dif === -1) return { texto: 'Mes pasado', cls: 'bg-slate-200 text-slate-600' };
  if (dif === 1) return { texto: 'Próximo mes', cls: 'bg-sky-100 text-sky-700' };
  if (dif < 0) return { texto: `Hace ${-dif} meses`, cls: 'bg-slate-200 text-slate-600' };
  return { texto: `En ${dif} meses`, cls: 'bg-sky-100 text-sky-700' };
};

// ------------------------------------------------------------
// Selector de mes: flechas + anio + cuadricula de 12 meses.
// Solo se pueden elegir los meses que tienen pestana en el libro.
// ------------------------------------------------------------
const SelectorMes = ({ hojas, valor, onCambiar, deshabilitado }) => {
  const actual = parseHoja(valor);
  const hoy = parseHoja(hojaDelMesActual());
  const [anioVista, setAnioVista] = useState(actual?.anio || hoy?.anio);
  useEffect(() => { if (actual?.anio) setAnioVista(actual.anio); }, [actual?.anio]);

  const anios = aniosDeHojas(hojas);
  const existentes = new Set(soloHojasMes(hojas));
  const anterior = hojaVecina(hojas, valor, -1);
  const siguiente = hojaVecina(hojas, valor, +1);
  const relacion = relacionConHoy(valor);

  return (
    <div>
      {/* Mes elegido, grande y con flechas */}
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => anterior && onCambiar(anterior)} disabled={!anterior || deshabilitado}
          aria-label="Mes anterior" title={anterior ? `Ir a ${etiquetaHoja(anterior)}` : 'No hay mes anterior'}
          className="w-11 h-11 grid place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-30">
          <ChevronLeft className="w-5 h-5" />
        </button>
        <div className="flex-1 min-w-0 text-center">
          <p className="text-[18px] font-extrabold text-slate-800 leading-tight truncate">{etiquetaHoja(valor)}</p>
          {relacion && <span className={`inline-block mt-0.5 px-2 py-0.5 rounded-full text-[11px] font-bold ${relacion.cls}`}>{relacion.texto}</span>}
        </div>
        <button type="button" onClick={() => siguiente && onCambiar(siguiente)} disabled={!siguiente || deshabilitado}
          aria-label="Mes siguiente" title={siguiente ? `Ir a ${etiquetaHoja(siguiente)}` : 'No hay mes siguiente'}
          className="w-11 h-11 grid place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-30">
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      {/* Anios (solo si hay mas de uno) */}
      {anios.length > 1 && (
        <div className="mt-3 flex gap-1.5 justify-center" role="tablist" aria-label="Año">
          {anios.map(a => (
            <button key={a} type="button" role="tab" aria-selected={a === anioVista} onClick={() => setAnioVista(a)}
              className={`h-8 px-3 rounded-lg text-[13px] font-bold transition ${a === anioVista ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
              {a}
            </button>
          ))}
        </div>
      )}

      {/* Cuadricula de meses del anio */}
      <div className="mt-3 grid grid-cols-6 gap-1.5">
        {MESES_CORTOS.map((corto, i) => {
          const hoja = nombreHoja(i + 1, anioVista);
          const existe = existentes.has(hoja);
          const elegido = actual && actual.mes === i + 1 && actual.anio === anioVista;
          const esHoy = hoy && hoy.mes === i + 1 && hoy.anio === anioVista;
          return (
            <button key={corto} type="button" disabled={!existe || deshabilitado} onClick={() => onCambiar(hoja)}
              title={existe ? `${MESES[i]} ${anioVista}${esHoy ? ' (mes actual)' : ''}` : `${MESES[i]} ${anioVista}: aún no se generó`}
              aria-pressed={!!elegido}
              className={`relative h-9 rounded-lg text-[12px] font-bold uppercase transition ${
                elegido ? 'bg-emerald-600 text-white shadow-sm'
                  : existe ? 'bg-white border border-slate-200 text-slate-700 hover:border-emerald-400 hover:text-emerald-700'
                    : 'bg-slate-50 text-slate-300 cursor-not-allowed'}`}>
              {corto}
              {esHoy && !elegido && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-slate-400 flex items-center gap-1.5">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block" aria-hidden="true" /> mes actual · en gris los meses que aún no existen
      </p>
    </div>
  );
};

// Respaldo si no se pudo leer la lista de pestanas del libro: 12 meses atras y
// 12 adelante del mes actual, para que el admin igual pueda navegar.
const ventanaDeMeses = () => {
  const hoy = parseHoja(hojaDelMesActual());
  if (!hoy) return [hojaDelMesActual()];
  const lista = [];
  for (let d = -12; d <= 12; d++) {
    const t = hoy.anio * 12 + (hoy.mes - 1) + d;
    const h = nombreHoja((t % 12) + 1, Math.floor(t / 12));
    if (parseHoja(h)) lista.push(h);
  }
  return lista;
};

const FILTROS = [
  { k: 'todas', label: 'Todas' },
  { k: 'disponibles', label: 'Disponibles' },
  { k: 'bloqueadas', label: 'Bloqueadas' },
];

const PanelControlAdmin = ({ isOpen, onClose, areas = [], config, onActualizar, hojaSeleccionada, hojasDisponibles = [], areaAdmin = '' }) => {
  const [mesTrabajoTmp, setMesTrabajoTmp] = useState(hojaSeleccionada || hojaDelMesActual());
  const [estadosAreas, setEstadosAreas] = useState({});
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [areaEnCurso, setAreaEnCurso] = useState('');
  const [mensaje, setMensaje] = useState(null);
  const [busqueda, setBusqueda] = useState('');
  const [filtro, setFiltro] = useState('todas');
  const [usuariosActivos, setUsuariosActivos] = useState([]);
  const prevIsOpen = useRef(false);
  const timerMensaje = useRef(null);

  const avisar = useCallback((tipo, texto, ms = 3000) => {
    clearTimeout(timerMensaje.current);
    setMensaje({ tipo, texto });
    timerMensaje.current = setTimeout(() => setMensaje(null), ms);
  }, []);
  useEffect(() => () => clearTimeout(timerMensaje.current), []);

  // Al abrir el panel, trabajar sobre el mes que el admin tiene visible.
  useEffect(() => {
    if (isOpen && !prevIsOpen.current) {
      setMesTrabajoTmp(hojaSeleccionada || hojaDelMesActual());
    }
    prevIsOpen.current = isOpen;
  }, [isOpen, hojaSeleccionada]);

  // Lista de meses del selector. Antes, si el padre no habia logrado leer las
  // pestanas (frecuente en el celular con red lenta), el selector quedaba con
  // UN solo mes y las flechas/meses salian deshabilitados. Ahora el panel la
  // vuelve a pedir al abrirse y, si tampoco puede, usa una ventana de +-12 meses.
  const [hojasPropias, setHojasPropias] = useState([]);
  const [sinListaMeses, setSinListaMeses] = useState(false);
  const hojasPadre = useMemo(() => soloHojasMes(hojasDisponibles), [hojasDisponibles]);
  useEffect(() => {
    if (!isOpen || hojasPadre.length > 1 || hojasPropias.length > 1) return undefined;
    let vivo = true;
    setSinListaMeses(false);
    (async () => {
      try {
        const lista = soloHojasMes(await getSheetMetadata());
        if (!vivo) return;
        if (lista.length > 1) setHojasPropias(lista); else setSinListaMeses(true);
      } catch (e) {
        console.error('Control de areas: no se pudo leer la lista de meses:', e);
        if (vivo) setSinListaMeses(true);
      }
    })();
    return () => { vivo = false; };
  }, [isOpen, hojasPadre.length, hojasPropias.length]);

  const opcionesMes = hojasPadre.length > 1 ? hojasPadre
    : hojasPropias.length > 1 ? hojasPropias
      : sinListaMeses ? ventanaDeMeses()
        : (hojasPadre.length ? hojasPadre : [mesTrabajoTmp || hojaDelMesActual()]);
  const usandoRespaldoMeses = sinListaMeses && hojasPadre.length <= 1 && hojasPropias.length <= 1;

  // Refs para que la carga NO se repita cada vez que el padre re-renderiza con
  // otra identidad de `areas`/`onActualizar`: antes, al bloquear un area el
  // padre se actualizaba, el efecto volvia a leer ESTADOS mientras la escritura
  // seguia en curso y el boton "regresaba" al estado anterior.
  const areasRef = useRef(areas);
  const onActualizarRef = useRef(onActualizar);
  const hojaSelRef = useRef(hojaSeleccionada);
  useEffect(() => { areasRef.current = areas; onActualizarRef.current = onActualizar; hojaSelRef.current = hojaSeleccionada; });
  const cargaIdRef = useRef(0);

  const publicar = useCallback((mes, estados) => {
    try { localStorage.setItem(`${STORAGE_KEY}_${mes}`, JSON.stringify(estados)); } catch { /* sin almacenamiento */ }
    // Solo notifica a PanelTrabajo si administra el MISMO mes que el panel tiene abierto;
    // para otros meses el modal trabaja de forma independiente.
    if (onActualizarRef.current && mes === hojaSelRef.current) onActualizarRef.current(estados);
  }, []);

  const cargarEstadosDesdeSheets = useCallback(async (mesTrabajo) => {
    const id = ++cargaIdRef.current;
    setCargando(true);
    try {
      const mapa = await leerEstadosDelMes(mesTrabajo);
      if (id !== cargaIdRef.current) return; // llego tarde: ya se pidio otro mes
      const estados = {};
      areasRef.current.forEach(area => { estados[area] = areaBloqueadaEn(mapa, area); });
      publicar(mesTrabajo, estados);
      setEstadosAreas(estados);
    } catch (e) {
      // Sin datos confiables NO se asume "todo disponible" (antes se mostraba
      // todo desbloqueado y se pisaba el estado guardado del panel de trabajo).
      console.error('Error al cargar ESTADOS:', e);
      if (id === cargaIdRef.current) avisar('error', 'No se pudo leer el estado de las áreas. Pulse recargar.', 6000);
    } finally {
      if (id === cargaIdRef.current) setCargando(false);
    }
  }, [publicar, avisar]);

  const areasClave = areas.join('|');
  useEffect(() => {
    if (isOpen && mesTrabajoTmp) cargarEstadosDesdeSheets(mesTrabajoTmp);
  }, [isOpen, mesTrabajoTmp, areasClave, cargarEstadosDesdeSheets]);

  // ============================================================
  // USUARIOS ACTIVOS — heartbeat cada 10s cuando panel abierto
  // ============================================================
  const cargarUsuariosActivos = useCallback(async () => {
    try {
      const result = await apiClient.getActiveUsers();
      setUsuariosActivos(result.users || []);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;
    cargarUsuariosActivos();
    const it = setInterval(cargarUsuariosActivos, 10000);
    return () => clearInterval(it);
  }, [isOpen, cargarUsuariosActivos]);

  // Areas que administra el panel: sin el area del admin (nunca se bloquea),
  // sin repetidas y en orden alfabetico fijo (antes se reordenaban al
  // bloquear y la fila "saltaba" de lugar).
  const todasLasAreas = useMemo(() => {
    const filtradas = areaAdmin ? areas.filter(a => a !== areaAdmin) : areas;
    return [...new Set(filtradas)].sort((a, b) => a.localeCompare(b, 'es'));
  }, [areas, areaAdmin]);

  const bloqueadas = todasLasAreas.filter(a => estadosAreas[a] === true).length;
  const disponibles = todasLasAreas.length - bloqueadas;
  const conteo = { todas: todasLasAreas.length, disponibles, bloqueadas };

  const areasFiltradas = useMemo(() => {
    const term = busqueda.toLowerCase().trim();
    return todasLasAreas.filter(a => {
      if (term && !a.toLowerCase().includes(term)) return false;
      if (filtro === 'disponibles') return estadosAreas[a] !== true;
      if (filtro === 'bloqueadas') return estadosAreas[a] === true;
      return true;
    });
  }, [todasLasAreas, busqueda, estadosAreas, filtro]);

  const ocupado = guardando || cargando;

  const aplicarLote = async (estado) => {
    if (!config?.appsScriptUrl || ocupado) return;
    const mes = mesTrabajoTmp;
    const bloquear = estado === 'FINALIZADO';
    const areasCambiables = todasLasAreas.filter(a => (estadosAreas[a] === true) !== bloquear);
    if (areasCambiables.length === 0) {
      avisar('success', `Todas las áreas ya están ${bloquear ? 'bloqueadas' : 'disponibles'} en ${etiquetaHoja(mes)}.`);
      return;
    }
    const pregunta = bloquear
      ? `¿Bloquear ${areasCambiables.length} área(s) en ${etiquetaHoja(mes)}?\n\nLos jefes ya NO podrán editar el rol de ese mes.`
      : `¿Desbloquear ${areasCambiables.length} área(s) en ${etiquetaHoja(mes)}?\n\nLos jefes podrán volver a editar el rol de ese mes.`;
    if (!window.confirm(pregunta)) return;

    setGuardando(true);
    try {
      const accion = bloquear ? 'marcarLoteFinalizado' : 'desmarcarLoteFinalizado';
      await postToAppsScript(config.appsScriptUrl, { accion, mes, areas: areasCambiables });
      if (!bloquear && mes === hojaSeleccionada) {
        areasCambiables.forEach(a => window.dispatchEvent(new CustomEvent('area-desbloqueada', { detail: { area: a } })));
      }
      avisar(bloquear ? 'warning' : 'success', `${areasCambiables.length} área(s) ${bloquear ? 'bloqueada(s)' : 'desbloqueada(s)'} en ${etiquetaHoja(mes)}.`, 4000);
    } catch (e) {
      console.error('Error en lote:', e);
      avisar('error', 'No se pudo aplicar el cambio a todas. Se muestra lo que realmente quedó guardado.', 6000);
    } finally {
      // Siempre se vuelve a leer ESTADOS: lo que se ve es lo que quedo guardado
      // (si el lote fallo a medias, la lista no miente).
      await cargarEstadosDesdeSheets(mes);
      setGuardando(false);
    }
  };

  const toggleArea = async (area) => {
    if (ocupado) return;
    const mes = mesTrabajoTmp;
    const anteriores = estadosAreas;
    const nuevoEstado = !anteriores[area];
    const nuevosEstados = { ...anteriores, [area]: nuevoEstado };
    setEstadosAreas(nuevosEstados);
    setGuardando(true);
    setAreaEnCurso(area);

    try {
      if (!config?.appsScriptUrl) throw new Error('Sin conexion de escritura configurada');
      const accion = nuevoEstado ? 'marcarFinalizado' : 'desmarcarFinalizado';
      await postToAppsScript(config.appsScriptUrl, { accion, mes, area });
      // Solo se publica al panel de trabajo cuando el servidor CONFIRMO.
      publicar(mes, nuevosEstados);
      if (!nuevoEstado && mes === hojaSeleccionada) {
        window.dispatchEvent(new CustomEvent('area-desbloqueada', { detail: { area } }));
      }
      avisar(nuevoEstado ? 'warning' : 'success', `${area}: ${nuevoEstado ? 'bloqueada' : 'disponible'} en ${etiquetaHoja(mes)}.`, 2500);
    } catch (e) {
      // Antes el error se ignoraba y el boton quedaba en un estado que no
      // existia en la hoja. Ahora se revierte y se avisa.
      console.error('Error al cambiar estado del area:', e);
      setEstadosAreas(anteriores);
      avisar('error', `${area}: no se pudo ${nuevoEstado ? 'bloquear' : 'desbloquear'}. Intente de nuevo.`, 6000);
    } finally {
      setGuardando(false);
      setAreaEnCurso('');
    }
  };

  if (!isOpen) return null;

  const mesTrabajo = mesTrabajoTmp || hojaDelMesActual();
  const distintoDelPanel = hojaSeleccionada && mesTrabajo !== hojaSeleccionada;
  const IconoMensaje = mensaje?.tipo === 'error' ? AlertTriangle : CheckCircle2;
  const claseMensaje = {
    success: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    warning: 'bg-amber-50 text-amber-700 border-amber-200',
    error: 'bg-red-50 text-red-700 border-red-200',
  }[mensaje?.tipo] || 'bg-slate-50 text-slate-700 border-slate-200';

  return (
    <ModalBase
      onClose={onClose}
      titulo="Control de áreas"
      subtitulo={`Bloquear o habilitar la edición del rol · ${etiquetaHoja(mesTrabajo)}`}
      icono={Shield}
      ancho="sm:max-w-3xl"
      pantallaCompleta
      z="z-[300]"
      cuerpoClassName="p-0"
      fondoCuerpo="bg-slate-50"
      accionesCabecera={(
        <button onClick={() => cargarEstadosDesdeSheets(mesTrabajo)} disabled={cargando} aria-label="Recargar estados" title="Volver a leer el estado guardado"
          className="w-10 h-10 grid place-items-center rounded-full hover:bg-white/15 active:bg-white/25 disabled:opacity-50">
          <RefreshCw className={`w-5 h-5 ${cargando ? 'animate-spin' : ''}`} />
        </button>
      )}
      pie={<p className="text-xs text-slate-400 text-center">Los cambios se guardan al instante y los ven todos los usuarios.</p>}
    >
      <div className="px-4 sm:px-6 py-4 bg-white border-b border-slate-200 space-y-4">
        {/* Que significa cada estado */}
        <div className="flex gap-2.5 rounded-xl bg-sky-50 px-3 py-2.5 text-[12px] leading-snug text-sky-900">
          <Info className="w-4 h-4 flex-shrink-0 mt-0.5 text-sky-500" aria-hidden="true" />
          <p>
            <strong className="inline-flex items-center gap-1"><Unlock className="w-3 h-3" />Disponible:</strong> el jefe del área puede editar su rol de ese mes.{' '}
            <strong className="inline-flex items-center gap-1"><Lock className="w-3 h-3" />Bloqueada:</strong> el rol queda cerrado y solo se puede ver.
            El bloqueo es <strong>por mes</strong>: elija primero el mes.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Paso 1: mes */}
          <section className="rounded-xl border border-slate-200 p-4">
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-3 flex items-center gap-1.5">
              <span className="w-5 h-5 grid place-items-center rounded-full bg-slate-800 text-white text-[10px]">1</span>
              <CalendarDays className="w-3.5 h-3.5" /> Mes que va a controlar
            </p>
            <SelectorMes hojas={opcionesMes} valor={mesTrabajo} onCambiar={setMesTrabajoTmp} deshabilitado={guardando} />
            {usandoRespaldoMeses && (
              <p className="mt-2 text-[11px] text-amber-700">No se pudo leer qué meses existen en el libro; se muestran 12 meses atrás y 12 adelante.</p>
            )}
            {distintoDelPanel && (
              <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] text-amber-800">
                <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-px" />
                <span>Su panel muestra <strong>{etiquetaHoja(hojaSeleccionada)}</strong>, pero aquí está controlando <strong>{etiquetaHoja(mesTrabajo)}</strong>.{' '}
                  <button type="button" className="underline font-bold" onClick={() => setMesTrabajoTmp(hojaSeleccionada)}>Usar {etiquetaHoja(hojaSeleccionada)}</button>
                </span>
              </p>
            )}
          </section>

          {/* Paso 2: resumen y acciones masivas */}
          <section className="rounded-xl border border-slate-200 p-4 flex flex-col">
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-3 flex items-center gap-1.5">
              <span className="w-5 h-5 grid place-items-center rounded-full bg-slate-800 text-white text-[10px]">2</span>
              Estado de {etiquetaHoja(mesTrabajo)}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-emerald-50 px-3 py-2.5">
                <p className="text-[24px] font-extrabold leading-none tabular-nums text-emerald-700">{cargando ? '…' : disponibles}</p>
                <p className="mt-1 text-[12px] font-semibold text-emerald-700 flex items-center gap-1"><Unlock className="w-3 h-3" /> Disponibles</p>
              </div>
              <div className="rounded-xl bg-slate-100 px-3 py-2.5">
                <p className="text-[24px] font-extrabold leading-none tabular-nums text-slate-700">{cargando ? '…' : bloqueadas}</p>
                <p className="mt-1 text-[12px] font-semibold text-slate-600 flex items-center gap-1"><Lock className="w-3 h-3" /> Bloqueadas</p>
              </div>
            </div>
            <div className="mt-auto pt-3">
              <p className="text-[11px] text-slate-400 mb-1.5">Todas las áreas a la vez (se pide confirmación):</p>
              <div className="flex items-center gap-2">
                <button onClick={() => aplicarLote('DISPONIBLE')} disabled={ocupado || disponibles === todasLasAreas.length}
                  className="flex-1 h-10 px-3 text-[13px] font-bold rounded-xl bg-white text-emerald-700 border border-emerald-300 hover:bg-emerald-50 disabled:opacity-40 flex items-center justify-center gap-1.5">
                  <Unlock className="w-3.5 h-3.5" /> Desbloquear todas
                </button>
                <button onClick={() => aplicarLote('FINALIZADO')} disabled={ocupado || bloqueadas === todasLasAreas.length}
                  className="flex-1 h-10 px-3 text-[13px] font-bold rounded-xl bg-white text-red-600 border border-red-300 hover:bg-red-50 disabled:opacity-40 flex items-center justify-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" /> Bloquear todas
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* Busqueda y filtro */}
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input type="text" value={busqueda} onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar área..." aria-label="Buscar área"
              className={`${claseInput} pl-10 pr-10`} />
            {busqueda && (
              <button onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda" className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 grid place-items-center text-gray-400 hover:text-gray-600">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="flex rounded-xl bg-slate-100 p-1" role="tablist" aria-label="Filtrar áreas">
            {FILTROS.map(f => (
              <button key={f.k} type="button" role="tab" aria-selected={filtro === f.k} onClick={() => setFiltro(f.k)}
                className={`flex-1 sm:flex-none h-9 px-3 rounded-lg text-[12px] font-bold whitespace-nowrap transition ${filtro === f.k ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                {f.label} <span className="tabular-nums opacity-60">{conteo[f.k]}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {mensaje && (
        <div role="status" className={`sticky top-0 z-10 px-4 sm:px-6 py-2.5 text-center text-sm font-medium flex items-center justify-center gap-2 border-b ${claseMensaje}`}>
          <IconoMensaje className="w-4 h-4 flex-shrink-0" />
          {mensaje.texto}
        </div>
      )}

      <div className="p-4 sm:p-6">
        {cargando && !Object.keys(estadosAreas).length ? (
          <div className="flex items-center justify-center h-32">
            <Loader2 className="w-6 h-6 animate-spin text-gray-400" />
          </div>
        ) : areasFiltradas.length === 0 ? (
          <div className="text-center py-10 text-gray-400 text-sm">
            {busqueda ? 'No se encontraron áreas con ese nombre.'
              : filtro === 'disponibles' ? `Todas las áreas están bloqueadas en ${etiquetaHoja(mesTrabajo)}.`
                : filtro === 'bloqueadas' ? `Ninguna área está bloqueada en ${etiquetaHoja(mesTrabajo)}.`
                  : 'No hay áreas.'}
          </div>
        ) : (
          <div className={`space-y-2 transition-opacity ${cargando ? 'opacity-60' : ''}`}>
            {areasFiltradas.map(area => {
              const bloqueado = estadosAreas[area] === true;
              const enCurso = areaEnCurso === area;
              const usuariosEnArea = usuariosActivos.filter(u => u.area === area);
              return (
                <div key={area} className={`flex items-center justify-between px-3 sm:px-4 py-3 rounded-2xl border transition-all ${
                  bloqueado ? 'bg-slate-50 border-slate-200' : 'bg-white border-emerald-200'
                }`}>
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${bloqueado ? 'bg-slate-200' : 'bg-emerald-100'}`}>
                      {bloqueado ? <Lock className="w-4 h-4 text-slate-500" /> : <Unlock className="w-4 h-4 text-emerald-600" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="font-medium text-gray-700 text-sm truncate" title={area}>{area}</p>
                        {usuariosEnArea.length > 0 && (
                          <div className="flex items-center -space-x-1.5">
                            {usuariosEnArea.slice(0, 5).map(u => (
                              <div key={u.user_id} title={`${u.nombre} (${u.seconds_ago}s)`}
                                className="w-5 h-5 rounded-full border-2 border-white flex items-center justify-center text-white text-[9px] font-bold flex-shrink-0"
                                style={{ backgroundColor: colorUsuario(u) }}>
                                {u.nombre?.charAt(0) || '?'}
                              </div>
                            ))}
                            {usuariosEnArea.length > 5 && <span className="text-[10px] text-gray-500 ml-1">+{usuariosEnArea.length - 5}</span>}
                          </div>
                        )}
                      </div>
                      <p className="text-xs mt-0.5 flex items-center gap-2">
                        <span className={`inline-flex items-center px-1.5 py-px rounded-md font-bold ${bloqueado ? 'bg-slate-200 text-slate-600' : 'bg-emerald-100 text-emerald-700'}`}>
                          {enCurso ? 'Guardando…' : bloqueado ? 'Bloqueada' : 'Disponible'}
                        </span>
                        {usuariosEnArea.length > 0 && <span className="text-gray-400">{usuariosEnArea.length} conectado(s)</span>}
                      </p>
                    </div>
                  </div>
                  <button onClick={() => toggleArea(area)} disabled={ocupado}
                    title={bloqueado ? `Permitir que ${area} edite su rol de ${etiquetaHoja(mesTrabajo)}` : `Cerrar el rol de ${area} en ${etiquetaHoja(mesTrabajo)}`}
                    className={`h-10 min-w-[118px] px-3 text-[13px] font-bold rounded-xl transition-all flex-shrink-0 ml-3 flex items-center justify-center gap-1.5 disabled:opacity-50 ${
                      bloqueado
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'bg-white text-red-600 hover:bg-red-50 border border-red-300'
                    }`}>
                    {enCurso ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      : bloqueado ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                    {bloqueado ? 'Desbloquear' : 'Bloquear'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </ModalBase>
  );
};

export default PanelControlAdmin;
