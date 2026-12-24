// src/components/ocr/ModalSolicitudCambioTurno.jsx
// BANDEJA DE SOLICITUDES DE CAMBIO DE TURNO — v4
// Conducto regular: conformidad del compañero (intercambios) -> Jefe de Area
// -> Jefe de Departamento -> Jefe de Division -> Direccion (decide) ->
// rol (la aprobacion de Direccion lo aplica; el Administrador solo cierra si
// no hay Direccion). Jefes y Direccion FIRMAN con su
// contraseña: cada decision queda sellada y se puede verificar.
//
// v4: organizada por la RELACION con la solicitud, no solo por estado. Antes,
// en cuanto el jefe firmaba, la solicitud desaparecia de "Te toca" y quedaba
// escondida en "En curso": parecia que nunca le habia llegado. Ahora:
//   Por resolver · Mis solicitudes · Revisadas por mí · Todas (admin)
// y cada tarjeta muestra SIN abrirla en que paso del conducto esta.
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Inbox, RefreshCw, Loader2, ChevronDown, AlertCircle, Check, Ban,
  Calendar, ArrowRight, CheckCircle2, XCircle, Clock, Handshake, Info,
  PenLine, ShieldCheck, Shield, FileDown, Undo2, UserCheck, Send, Eye,
} from 'lucide-react';
import { COLOR_PRIMARIO, MESES, TURNO_MAP, iniciales } from './constantes';
import { apiClient } from './services/apiClient';
import { ESTADOS, ESTADOS_META, claveVistas, tieneNovedad, diasParaVencer } from './services/solicitudesService';
import SolicitudesCambioTurno from './SolicitudesCambioTurno';
import ModalBase, { claseBotonPrimario, claseBotonSecundario } from '../ui/ModalBase';
import { ahoraLima } from '../../utils/fechaLima';

export const NIVEL_LABELS_APP = {
  0: 'Conformidad del compañero',
  1: 'Jefe de Área',
  2: 'Jefe de Departamento',
  3: 'Jefe de División',
  7: 'Dirección',
  4: 'Administrador',
};

// Pasos que deciden y firman con contraseña.
const NIVELES_CON_FIRMA = [1, 2, 3, 7];

const accionDe = (h) => h.accion || h.estado;
const porFecha = (a, b) => String(b.creado_en || b.fecha_solicitud).localeCompare(String(a.creado_en || a.fecha_solicitud));

/** Paso de la cadena que debe actuar ahora (por posicion, como el backend). */
const pasoActual = (s) => {
  const aprobados = (s.historial || []).filter(h => accionDe(h) === 'APROBADO').length;
  return { idx: aprobados, paso: (s.cadena || [])[aprobados] || null };
};

const formatearFecha = (iso) => {
  if (!iso) return '';
  const f = new Date(iso);
  return isNaN(f.getTime()) ? iso : f.toLocaleString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

// Direccion: el backend guarda el nombre de quien(es) tienen el cargo; las
// solicitudes antiguas solo dicen "Dirección" (ahi no se sabe quien firma).
const direccionConNombre = (p) => p?.nivel === 7 && p?.nombre && p.nombre !== 'Dirección';
const nombrePaso = (p) => (p?.nivel === 4 ? 'Administrador' : p?.nivel === 7 && !direccionConNombre(p) ? 'Dirección' : p?.nombre || '—');
// " (Jefe de Área)" / " (Dirección)" detras del nombre, salvo que el nombre ya lo diga.
const cargoDe = (p) => (p && p.nivel !== 4 && (p.nivel !== 7 || direccionConNombre(p)) ? ` (${NIVEL_LABELS_APP[p.nivel]})` : '');

/** Una frase con el estado real: lo que se lee en la tarjeta sin abrirla. */
const situacion = (s) => {
  const { idx, paso } = pasoActual(s);
  const total = (s.cadena || []).length;
  const rechazo = [...(s.historial || [])].reverse().find(h => accionDe(h) === 'DESAPROBADO');
  if (s.estado === ESTADOS.APROBADO) return { tono: 'ok', texto: 'Aprobada y registrada en el rol' };
  if (s.estado === ESTADOS.CANCELADO) return { tono: 'gris', texto: 'Cancelada por el solicitante' };
  if (s.estado === ESTADOS.DESAPROBADO) {
    if (rechazo?.aprobador_nombre === 'Sistema') return { tono: 'mal', texto: 'Cerrada: venció el plazo sin decidir' };
    if (rechazo?.devolucion_tecnica) return { tono: 'mal', texto: `Devuelta por la oficina: ${rechazo.observaciones || 'problema técnico'}` };
    if (rechazo?.nivel === 0) return { tono: 'mal', texto: `${rechazo.aprobador_nombre} no aceptó el intercambio` };
    return { tono: 'mal', texto: `Denegada por ${rechazo?.aprobador_nombre || '—'} (${NIVEL_LABELS_APP[rechazo?.nivel] || 'revisor'})` };
  }
  if (s._puedeActuar) return { tono: 'toca', texto: `Paso ${idx + 1} de ${total} · Te toca${s._comoEncargado ? ` (encargado de ${paso?.nombre})` : ''}` };
  if (!paso) return { tono: 'gris', texto: 'En proceso' };
  return {
    tono: 'espera',
    texto: paso.nivel === 0
      ? `Paso ${idx + 1} de ${total} · Esperando que ${paso.nombre} acepte`
      : `Paso ${idx + 1} de ${total} · Ahora: ${nombrePaso(paso)}${cargoDe(paso)}`,
  };
};

const TONO = {
  ok: 'text-emerald-700', mal: 'text-red-700', gris: 'text-slate-500', toca: 'text-amber-800 font-bold', espera: 'text-slate-600',
};

/* ============================================================
   PIEZAS
   ============================================================ */
const ChipTurno = ({ codigo }) => {
  const t = TURNO_MAP[codigo];
  return (
    <span className="inline-flex items-center justify-center min-w-[30px] h-6 px-1.5 rounded-md text-[11px] font-extrabold"
      style={t ? { backgroundColor: t.color, color: t.texto } : { backgroundColor: '#f1f5f9', color: '#64748b' }}
      title={t?.nombre || 'Sin turno'}>
      {codigo && codigo !== 'S/T' ? codigo : 'S/T'}
    </span>
  );
};

/** Plazo para decidir: el backend la cierra al llegar el primer dia del cambio. */
const ChipVence = ({ dias }) => {
  if (dias === null || dias === undefined || dias > 3) return null;
  const texto = dias <= 0 ? 'Vence hoy' : dias === 1 ? 'Vence mañana' : `Vence en ${dias} días`;
  return <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${dias <= 1 ? 'bg-red-100 text-red-700' : 'bg-orange-50 text-orange-700'}`}>{texto}</span>;
};

/** Barra del conducto: un segmento por paso (hecho, actual, denegado, pendiente). */
const Progreso = ({ s }) => {
  const cadena = s.cadena || [];
  if (!cadena.length) return null;
  const { idx } = pasoActual(s);
  return (
    <div className="flex gap-1" aria-hidden="true">
      {cadena.map((c, i) => {
        const cls = s.estado === ESTADOS.APROBADO || i < idx ? 'bg-emerald-500'
          : i === idx && s.estado === ESTADOS.DESAPROBADO ? 'bg-red-500'
            : i === idx && s.estado === ESTADOS.PENDIENTE ? (s._puedeActuar ? 'bg-amber-500 animate-pulse' : 'bg-amber-400')
              : 'bg-slate-200';
        return <span key={i} title={`${NIVEL_LABELS_APP[c.nivel] || ''}: ${nombrePaso(c)}`} className={`h-1.5 flex-1 rounded-full ${cls}`} />;
      })}
    </div>
  );
};

/* ============================================================
   FLUJO DE APROBACION: de la solicitud al registro en el rol
   ============================================================ */
/** "3 min", "2 h 10 min", "1 d 4 h" entre dos fechas ISO. */
const duracion = (desde, hasta) => {
  const a = new Date(desde).getTime(), b = new Date(hasta).getTime();
  if (!a || !b || b < a) return '';
  const min = Math.round((b - a) / 60000);
  if (min < 1) return 'menos de 1 min';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h${min % 60 ? ` ${min % 60} min` : ''}`;
  return `${Math.floor(h / 24)} d${h % 24 ? ` ${h % 24} h` : ''}`;
};

const Avatar = ({ nombre, tono = 'slate' }) => {
  const cls = {
    slate: 'bg-slate-100 text-slate-600', verde: 'bg-emerald-100 text-emerald-800', ambar: 'bg-amber-100 text-amber-800',
    rojo: 'bg-red-100 text-red-700', cielo: 'bg-sky-100 text-sky-700',
  }[tono];
  return <span className={`grid h-8 w-8 flex-shrink-0 place-items-center rounded-full text-[11px] font-extrabold ${cls}`} aria-hidden="true">{iniciales(nombre) || '·'}</span>;
};

const ETIQUETA_PASO = { 0: 'Conformidad', 1: 'Jefe de Área', 2: 'Jefe de Departamento', 3: 'Jefe de División', 7: 'Dirección', 4: 'Administrador' };

/** Nodo de la linea: circulo + conector hacia el siguiente. */
const Nodo = ({ estado, ultimo, children }) => {
  const circulo = {
    inicio: 'bg-sky-600 text-white ring-4 ring-sky-100',
    hecho: 'bg-emerald-600 text-white ring-4 ring-emerald-100',
    actual: 'bg-white text-amber-600 ring-4 ring-amber-200 border-2 border-amber-500',
    denegado: 'bg-red-600 text-white ring-4 ring-red-100',
    pendiente: 'bg-white text-slate-400 border-2 border-dashed border-slate-300',
    fin_ok: 'bg-emerald-600 text-white ring-4 ring-emerald-100',
    fin_mal: 'bg-slate-500 text-white ring-4 ring-slate-100',
  }[estado];
  const linea = ['inicio', 'hecho'].includes(estado) ? 'bg-emerald-400' : 'border-l-2 border-dashed border-slate-200 bg-transparent';
  return (
    <li className="relative flex gap-3.5 pb-4 last:pb-0">
      {!ultimo && <span className={`absolute left-[15px] top-9 bottom-0 w-0.5 ${linea}`} aria-hidden="true" />}
      <span className={`relative z-[1] mt-0.5 grid h-8 w-8 flex-shrink-0 place-items-center rounded-full ${circulo}`}>{children[0]}</span>
      <div className="min-w-0 flex-1">{children[1]}</div>
    </li>
  );
};

const Pastilla = ({ tono, children }) => {
  const cls = { verde: 'bg-emerald-50 text-emerald-700 border-emerald-200', ambar: 'bg-amber-50 text-amber-800 border-amber-200', rojo: 'bg-red-50 text-red-700 border-red-200', gris: 'bg-slate-50 text-slate-500 border-slate-200' }[tono];
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${cls}`}>{children}</span>;
};

const FlujoAprobacion = ({ s }) => {
  const cadena = s.cadena || [];
  const historial = s.historial || [];
  const aprobados = historial.filter(h => accionDe(h) === 'APROBADO');
  const { idx } = pasoActual(s);
  const rechazo = [...historial].reverse().find(h => accionDe(h) === 'DESAPROBADO');
  const cancelacion = historial.find(h => accionDe(h) === 'CANCELADO');
  const inicio = s.creado_en || s.fecha_solicitud;
  const firmas = aprobados.length;
  const total = cadena.length;
  const ultimoEvento = [...historial].reverse().find(h => h.fecha)?.fecha;

  const resumen = s.estado === ESTADOS.APROBADO
    ? { tono: 'verde', texto: `Completado${inicio && ultimoEvento ? ` en ${duracion(inicio, ultimoEvento)}` : ''}` }
    : s.estado === ESTADOS.PENDIENTE
      ? { tono: 'ambar', texto: `${firmas} de ${total} pasos · abierta hace ${duracion(inicio, new Date().toISOString()) || '—'}` }
      : s.estado === ESTADOS.CANCELADO ? { tono: 'gris', texto: 'Cancelada' } : { tono: 'rojo', texto: 'Cerrada sin aprobar' };

  let anterior = inicio;
  const pasos = cadena.map((c, i) => {
    let estado = 'pendiente', h = null;
    if (i < idx) { estado = 'hecho'; h = aprobados[i]; }
    else if (i === idx && s.estado === ESTADOS.DESAPROBADO) { estado = 'denegado'; h = rechazo; }
    else if (i === idx && s.estado === ESTADOS.PENDIENTE) estado = 'actual';
    else if (s.estado !== ESTADOS.PENDIENTE) estado = 'omitido';
    const tardo = h?.fecha ? duracion(anterior, h.fecha) : '';
    const esperando = estado === 'actual' ? duracion(anterior, new Date().toISOString()) : '';
    if (h?.fecha) anterior = h.fecha;
    return { c, i, estado, h, tardo, esperando };
  }).filter(p => p.estado !== 'omitido');

  return (
    <section aria-label="Flujo de aprobación" className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-gradient-to-r from-slate-50 to-white px-4 py-2.5">
        <p className="flex items-center gap-1.5 text-[12px] font-extrabold uppercase tracking-wide text-slate-600">
          <Shield className="h-4 w-4 text-emerald-700" /> Flujo de aprobación
        </p>
        <Pastilla tono={resumen.tono}>{resumen.texto}</Pastilla>
      </header>

      <ol className="px-4 py-4">
        {/* 1. La solicitud */}
        <Nodo estado="inicio">
          <Send className="h-3.5 w-3.5" />
          <div className="rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wide text-sky-700">Solicitud enviada</p>
            <div className="mt-1 flex items-center gap-2">
              <Avatar nombre={s.solicitante_nombre} tono="cielo" />
              <div className="min-w-0">
                <p className="truncate text-[13px] font-bold text-slate-900">{s.solicitante_nombre}</p>
                <p className="text-[11px] text-slate-500">{formatearFecha(inicio)}</p>
              </div>
            </div>
          </div>
        </Nodo>

        {/* 2. Cada paso del conducto regular */}
        {pasos.map(({ c, i, estado, h, tardo, esperando }) => {
          const sistema = h?.aprobador_nombre === 'Sistema';
          const quien = h?.aprobador_nombre && !sistema ? h.aprobador_nombre
            : c.nivel === 7 ? (direccionConNombre(c) ? c.nombre : 'Cualquier integrante de Dirección') : c.nivel === 4 ? 'Administrador' : c.nombre;
          const pastilla = estado === 'hecho'
            ? <Pastilla tono="verde"><Check className="h-3 w-3" strokeWidth={3} />{h?.registro ? 'Registrado' : c.nivel === 0 ? 'Aceptó' : 'Aprobó'}</Pastilla>
            : estado === 'denegado'
              ? <Pastilla tono="rojo"><XCircle className="h-3 w-3" />{sistema ? 'Venció el plazo' : h?.devolucion_tecnica ? 'Devuelta' : c.nivel === 0 ? 'No aceptó' : 'Denegó'}</Pastilla>
              : estado === 'actual'
                ? <Pastilla tono="ambar"><Clock className="h-3 w-3" />{s._puedeActuar ? 'Te toca' : 'En revisión'}</Pastilla>
                : <Pastilla tono="gris">Pendiente</Pastilla>;
          const caja = estado === 'actual' ? 'border-amber-200 bg-amber-50/50 shadow-sm'
            : estado === 'denegado' ? 'border-red-200 bg-red-50/40'
              : estado === 'hecho' ? 'border-slate-100 bg-white' : 'border-dashed border-slate-200 bg-white';
          return (
            <Nodo key={i} estado={estado}>
              {estado === 'hecho' ? <Check className="h-4 w-4" strokeWidth={3} />
                : estado === 'denegado' ? <XCircle className="h-4 w-4" />
                  : estado === 'actual' ? <Clock className="h-4 w-4" />
                    : <span className="text-[11px] font-bold">{i + 1}</span>}
              <div className={`rounded-xl border px-3 py-2.5 ${caja}`}>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Paso {i + 1} · {ETIQUETA_PASO[c.nivel] || `Nivel ${c.nivel}`}</p>
                  {pastilla}
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <Avatar nombre={sistema ? 'S' : quien} tono={estado === 'hecho' ? 'verde' : estado === 'denegado' ? 'rojo' : estado === 'actual' ? 'ambar' : 'slate'} />
                  <div className="min-w-0 flex-1">
                    <p className={`break-words text-[13px] leading-snug font-bold ${estado === 'pendiente' ? 'text-slate-500' : 'text-slate-900'}`}>{sistema ? 'Cierre automático del sistema' : quien}</p>
                    <p className="text-[11px] text-slate-500">
                      {h?.fecha ? formatearFecha(h.fecha) : estado === 'actual' ? `Esperando hace ${esperando || '—'}` : 'Aún no llega a este paso'}
                      {tardo && <span className="text-slate-400"> · tardó {tardo}</span>}
                    </p>
                  </div>
                </div>
                {h?.encargado_de && <p className="mt-1.5 text-[11px] font-semibold text-sky-700">Firmó como encargado temporal de {h.encargado_de}</p>}
                {h?.observaciones && (
                  <blockquote className="mt-2 rounded-lg border-l-4 border-slate-300 bg-slate-50 px-2.5 py-1.5 text-[12px] italic text-slate-600">“{h.observaciones}”</blockquote>
                )}
                {h?.firma && (
                  <p className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-lg bg-emerald-50 px-2 py-1 text-[11px] text-emerald-800">
                    <ShieldCheck className="h-3.5 w-3.5 flex-shrink-0" />
                    <span>Firmado {h.firma.metodo === 'contraseña' ? 'con contraseña' : 'con sesión'}</span>
                    <span className="whitespace-nowrap font-mono font-bold tracking-wide">{h.firma.codigo}</span>
                  </p>
                )}
              </div>
            </Nodo>
          );
        })}

        {/* 3. Resultado final */}
        <Nodo estado={s.estado === ESTADOS.APROBADO ? 'fin_ok' : s.estado === ESTADOS.PENDIENTE ? 'pendiente' : 'fin_mal'} ultimo>
          {s.estado === ESTADOS.APROBADO ? <CheckCircle2 className="h-4 w-4" /> : s.estado === ESTADOS.PENDIENTE ? <Calendar className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
          <div className={`rounded-xl px-3 py-2.5 ${s.estado === ESTADOS.APROBADO ? 'bg-emerald-600 text-white' : s.estado === ESTADOS.PENDIENTE ? 'border border-dashed border-slate-200 text-slate-500' : 'bg-slate-100 text-slate-700'}`}>
            <p className="text-[13px] font-bold">
              {s.estado === ESTADOS.APROBADO ? 'Cambio aplicado al rol de servicio'
                : s.estado === ESTADOS.PENDIENTE ? 'Cambio aplicado al rol'
                  : cancelacion ? `Cancelada por ${cancelacion.aprobador_nombre}` : 'Solicitud cerrada: el rol no cambia'}
            </p>
            <p className={`text-[11px] ${s.estado === ESTADOS.APROBADO ? 'text-emerald-50' : 'text-slate-500'}`}>
              {s.estado === ESTADOS.APROBADO ? `Los turnos ya figuran en el rol${ultimoEvento ? ` · ${formatearFecha(ultimoEvento)}` : ''}`
                : s.estado === ESTADOS.PENDIENTE ? 'Se aplica automáticamente con la última aprobación'
                  : formatearFecha(cancelacion?.fecha || rechazo?.fecha)}
            </p>
          </div>
        </Nodo>
      </ol>
    </section>
  );
};

/** Verificacion de firmas + constancia PDF (carga diferida del generador). */
const BloqueFirmas = ({ s }) => {
  const [estado, setEstado] = useState({ cargando: false, datos: null, error: '' });
  const [generando, setGenerando] = useState(false);
  if (!(s.historial || []).some(h => h.firma)) return null;
  const verificar = async () => {
    setEstado({ cargando: true, datos: null, error: '' });
    try {
      setEstado({ cargando: false, datos: await apiClient.getVerificacionFirmas(s.id), error: '' });
    } catch (e) {
      setEstado({ cargando: false, datos: null, error: e.message || 'No se pudo verificar.' });
    }
  };
  const constancia = async () => {
    setGenerando(true);
    try {
      const v = estado.datos || await apiClient.getVerificacionFirmas(s.id).catch(() => null);
      const { descargarConstancia } = await import('./ConstanciaSolicitudPDF');
      await descargarConstancia(s, v);
    } catch (e) {
      setEstado(x => ({ ...x, error: e.message || 'No se pudo generar la constancia.' }));
    } finally {
      setGenerando(false);
    }
  };
  const d = estado.datos;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={verificar} disabled={estado.cargando}
          className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-[12px] font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 disabled:opacity-50">
          {estado.cargando ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} Verificar firmas
        </button>
        <button type="button" onClick={constancia} disabled={generando}
          className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-[12px] font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 disabled:opacity-50">
          {generando ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />} Constancia PDF
        </button>
      </div>
      {estado.error && <p className="text-[12px] text-red-700">{estado.error}</p>}
      {d && (
        <div className={'rounded-lg px-3 py-2 text-[12px] ' + (d.valida ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800')}>
          <p className="font-bold">{d.valida ? 'Firmas válidas: el contenido no fue modificado.' : 'Atención: hay firmas que no son válidas.'}</p>
          <ul className="mt-1 space-y-0.5">
            {(d.firmas || []).map(f => (
              <li key={f.indice}>
                {f.valida ? '✓' : '✗'} {f.firmante_nombre} · {f.cargo} · <span className="font-mono">{f.codigo}</span>
                {!f.valida && <span> ({[!f.sello_ok && 'firma alterada', !f.contenido_ok && 'contenido modificado', !f.cadena_ok && 'cadena incompleta'].filter(Boolean).join(', ')})</span>}
              </li>
            ))}
          </ul>
          {d.decisiones_sin_firma > 0 && <p className="mt-1 opacity-80">{d.decisiones_sin_firma} decisión(es) anteriores a la firma electrónica.</p>}
        </div>
      )}
    </div>
  );
};

/** Panel para decidir (solo en el paso que le toca al usuario). */
const PanelDecision = ({ s, observacion, setObservacion, clave, setClave, procesando, onProcesar }) => {
  const { paso } = pasoActual(s);
  const esConformidad = paso?.nivel === 0;
  const esRegistro = paso?.nivel === 4;
  const pideFirma = NIVELES_CON_FIRMA.includes(paso?.nivel);
  // Ultimo paso: aprobar aplica el cambio al rol en el acto.
  const aplica = pasoActual(s).idx === (s.cadena || []).length - 1 && !esConformidad;
  const faltanPormenores = !esConformidad && observacion.trim().length < 3;
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 space-y-2.5">
      <p className="flex items-start gap-2 text-[13px] font-semibold text-amber-900">
        <UserCheck className="mt-0.5 h-4 w-4 flex-shrink-0" />
        {esConformidad
          ? `${s.solicitante_nombre} propone este intercambio contigo. ¿Lo aceptas?`
          : esRegistro
            ? 'No hay Dirección en este conducto: su aprobación aplica el cambio al rol. Devuélvala solo si hay un problema técnico (por ejemplo, el turno ya cambió).'
            : `Te toca como ${NIVEL_LABELS_APP[paso?.nivel] || 'revisor'}${s._comoEncargado ? ` (encargado de ${paso?.nombre})` : ''}. Revise los cambios y decida.`}
      </p>
      <label className="block">
        <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
          {esConformidad
            ? <>Observación <span className="normal-case font-medium text-slate-400">(obligatoria si no aceptas)</span></>
            : <>Pormenores de su decisión <span className="normal-case font-semibold text-red-600">· obligatorio para aprobar o denegar</span></>}
        </span>
        <textarea value={observacion} onChange={e => setObservacion(e.target.value)} rows={2} maxLength={500}
          placeholder={esConformidad ? 'Opcional si aceptas'
            : 'Ej.: Conforme, se cuenta con personal de reemplazo para los días indicados.'}
          aria-required={!esConformidad}
          className="mt-1 w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-[14px] sm:text-[13px] focus:outline-none focus:ring-2 focus:ring-emerald-500/25" />
        {faltanPormenores && (
          <span className="mt-1 block text-[11px] text-slate-500">Escriba al menos 3 caracteres para habilitar los botones. Quedará en el historial y en la constancia.</span>
        )}
      </label>
      {aplica && (
        <p className="flex items-start gap-1.5 rounded-lg bg-white/70 px-2.5 py-2 text-[12px] font-semibold text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" /> Es el último paso: al aprobar, los turnos se cambian en el rol de inmediato.
        </p>
      )}
      {pideFirma && (
        <label className="block">
          <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
            <PenLine className="h-3.5 w-3.5" /> Firma: su contraseña
          </span>
          <input type="password" value={clave} onChange={e => setClave(e.target.value)} autoComplete="current-password"
            placeholder="Escriba su contraseña para firmar"
            className="mt-1 w-full h-11 rounded-xl border border-slate-200 bg-white px-3 text-[14px] sm:text-[13px] focus:outline-none focus:ring-2 focus:ring-emerald-500/25" />
          <span className="mt-1 block text-[11px] text-slate-500">Su decisión quedará firmada electrónicamente con su nombre, cargo, fecha y hora.</span>
        </label>
      )}
      <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
        <button type="button" onClick={() => onProcesar(s, ESTADOS.DESAPROBADO)} disabled={procesando || faltanPormenores || (pideFirma && !clave)}
          className={`${claseBotonSecundario} !bg-white border border-red-200 !text-red-600 hover:!bg-red-50`}>
          {procesando ? <Loader2 className="h-4 w-4 animate-spin" /> : esRegistro ? <Undo2 className="h-4 w-4" /> : <Ban className="h-4 w-4" />}
          {esConformidad ? 'No acepto' : esRegistro ? 'Devolver (problema técnico)' : 'Firmar y denegar'}
        </button>
        <button type="button" onClick={() => onProcesar(s, ESTADOS.APROBADO)} disabled={procesando || faltanPormenores || (pideFirma && !clave)}
          className={claseBotonPrimario} style={{ backgroundColor: COLOR_PRIMARIO }}>
          {procesando ? <Loader2 className="h-4 w-4 animate-spin" /> : pideFirma ? <PenLine className="h-4 w-4" /> : <Check className="h-4 w-4" />}
          {esConformidad ? 'Acepto el intercambio' : aplica ? (pideFirma ? 'Firmar y aplicar al rol' : 'Aprobar y aplicar al rol') : 'Firmar y aprobar'}
        </button>
      </div>
    </div>
  );
};

/* ============================================================
   TARJETA
   ============================================================ */
const Tarjeta = ({ s, abierta, onToggle, soloLectura, decision, onCancelar, procesando }) => {
  const meta = ESTADOS_META[s.estado] || ESTADOS_META[ESTADOS.PENDIENTE];
  const participantes = s.participantes || [];
  const dias = [...new Set(participantes.flatMap(p => (p.cambios || []).map(c => c.dia)))].sort((a, b) => a - b);
  const intercambio = s.tipo_cambio?.includes('INTERCAMBIO');
  const sit = situacion(s);
  const toca = s._puedeActuar && !soloLectura;

  return (
    <article className={`rounded-2xl border bg-white transition ${abierta ? 'border-slate-300 shadow-sm' : toca ? 'border-amber-300' : 'border-slate-200 hover:border-slate-300'}`}>
      <button type="button" onClick={onToggle} aria-expanded={abierta} className="w-full px-3.5 pt-3 pb-2.5 text-left">
        <div className="flex items-start gap-3">
          <span className={`w-10 h-10 rounded-xl grid place-items-center flex-shrink-0 ${intercambio ? 'bg-sky-50 text-sky-600' : 'bg-emerald-50 text-emerald-700'}`}>
            {intercambio ? <Handshake className="w-5 h-5" /> : <Calendar className="w-5 h-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 min-w-0 text-[14px] sm:text-[13px] font-bold text-slate-900 leading-tight">
              {s._nuevo && <span className="flex-shrink-0 rounded bg-sky-600 px-1.5 py-px text-[10px] font-extrabold uppercase tracking-wide text-white">Nuevo</span>}
              <span className="truncate">{participantes.map(p => p.nombre).filter(Boolean).join(' ⇄ ') || s.solicitante_nombre}</span>
            </p>
            <p className="mt-0.5 truncate text-[12px] text-slate-500">
              {intercambio ? 'Intercambio' : 'Cambio individual'} · {dias.length ? `día${dias.length > 1 ? 's' : ''} ${dias.join(', ')} de ` : ''}{MESES[(s.mes || 1) - 1]?.toLowerCase()} {s.anio}{s.area_solicitante ? ` · ${s.area_solicitante}` : ''}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1 flex-shrink-0">
            {s.estado === ESTADOS.PENDIENTE && <ChipVence dias={s._vence} />}
            {toca
              ? <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">Te toca</span>
              : <span className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${meta.cls}`}>{meta.etiqueta}</span>}
          </div>
        </div>
        <div className="mt-2.5 space-y-1.5 pl-[52px]">
          <Progreso s={s} />
          <div className="flex items-center justify-between gap-2">
            <p className={`truncate text-[12px] ${TONO[sit.tono]}`}>{sit.texto}</p>
            <ChevronDown className={`h-4 w-4 flex-shrink-0 text-slate-300 transition-transform ${abierta ? 'rotate-180' : ''}`} aria-hidden="true" />
          </div>
        </div>
      </button>

      {abierta && (
        <div className="space-y-3 border-t border-slate-100 px-3.5 pb-3.5 pt-3">
          {toca && decision}

          <section aria-label="Cambios solicitados" className="space-y-2">
            {participantes.map((p, i) => (
              <div key={i} className="rounded-xl border border-slate-100 p-3">
                <p className="mb-1.5 text-[13px] font-bold text-slate-800">{p.nombre}{p.area ? <span className="font-normal text-slate-400"> · {p.area}</span> : null}</p>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                  {(p.cambios || []).map((c, ci) => (
                    <span key={ci} className="inline-flex items-center gap-1.5 text-[12px] text-slate-600">
                      Día {c.dia}: <ChipTurno codigo={c.turno_actual} /><ArrowRight className="h-3.5 w-3.5 text-slate-300" /><ChipTurno codigo={c.turno_nuevo} />
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </section>

          <div className="rounded-xl bg-slate-50 px-3 py-2.5">
            <p className="mb-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-400">Motivo</p>
            <p className="whitespace-pre-wrap text-[13px] text-slate-700">{s.motivo || '-'}</p>
            {s.pormenores && <p className="mt-1.5 whitespace-pre-wrap text-[12px] text-slate-500">{s.pormenores}</p>}
          </div>

          <FlujoAprobacion s={s} />

          <BloqueFirmas s={s} />

          <div className="flex flex-wrap items-center justify-between gap-2">
            {s.id && <p className="text-[11px] text-slate-400">Código: <span className="font-mono font-semibold uppercase">{s.id}</span></p>}
            {s.estado === ESTADOS.PENDIENTE && s._esMia && !soloLectura && (
              <button type="button" onClick={() => onCancelar(s)} disabled={procesando}
                className="h-9 px-3 rounded-lg border border-slate-200 text-[12px] font-bold text-red-600 hover:bg-red-50 flex items-center gap-1.5 disabled:opacity-50">
                <Ban className="h-4 w-4" /> Cancelar mi solicitud
              </button>
            )}
          </div>
        </div>
      )}
    </article>
  );
};

/* ============================================================
   COMPONENTE PRINCIPAL
   ============================================================ */
const FILTROS_ESTADO = [
  { k: '', label: 'Todas' },
  { k: ESTADOS.PENDIENTE, label: 'En curso' },
  { k: ESTADOS.APROBADO, label: 'Aprobadas' },
  { k: ESTADOS.DESAPROBADO, label: 'Denegadas' },
  { k: ESTADOS.CANCELADO, label: 'Canceladas' },
];

const VACIO = {
  TOCA: ['No tienes nada por resolver', 'Aquí aparecen las solicitudes que esperan tu firma o tu conformidad.'],
  MIAS: ['Aún no ha pedido cambios', 'Use "Solicitar un cambio de turno" para empezar.'],
  REVISADAS: ['Nada revisado todavía', 'Lo que firme (o los intercambios que le propongan) queda aquí para seguir su avance.'],
  TODAS: ['Sin solicitudes registradas', ''],
};

const ModalSolicitudCambioTurno = ({
  isOpen, onClose,
  hoja = '', mes = 0, anio = ahoraLima().getFullYear(), area = '',
  userName = 'ADMIN', userRol: userRolProp = 0,
  personal = [], companeros = null, turnosTexto = null, turnosMap = {},
  onCambioAplicado = null, vistaInicial = 'lista',
}) => {
  const storedUserRef = useRef(null);
  if (isOpen && !storedUserRef.current) {
    try { storedUserRef.current = JSON.parse(localStorage.getItem('ocr_user_data') || '{}'); } catch { storedUserRef.current = {}; }
  }
  const storedUser = storedUserRef.current || {};
  const rolesSesion = (storedUser?.roles || []).map(Number);
  const userRol = storedUser?.rol_principal ?? (rolesSesion.length ? Math.max(...rolesSesion) : userRolProp);
  const esAdmin = rolesSesion.includes(4) || userRol === 4;
  const esDireccion = rolesSesion.includes(7);
  const decide = esAdmin || esDireccion || [1, 2, 3].includes(userRol) || rolesSesion.some(r => r >= 1 && r <= 3);

  const [vista, setVista] = useState('lista');
  const [lista, setLista] = useState([]);
  const [todas, setTodas] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [tab, setTab] = useState('TOCA');
  const [filtro, setFiltro] = useState('');
  const [expandida, setExpandida] = useState(null);
  const [observacion, setObservacion] = useState('');
  const [clave, setClave] = useState(''); // contraseña de firma (no se guarda)
  const [procesando, setProcesando] = useState(false);
  const procesandoRef = useRef(false);
  const [fallas, setFallas] = useState({ bandeja: false, mias: false, revisadas: false });
  // Ultima vez que abrio la bandeja (antes de marcar todo como visto ahora).
  const vistoRef = useRef(Infinity);

  const cargar = async ({ elegirPestana = false } = {}) => {
    setCargando(true);
    setError('');
    try {
      const [rB, rM, rR, rT] = await Promise.allSettled([
        apiClient.getBandejaSolicitudes(), apiClient.getSolicitudes(), apiClient.getRevisadasSolicitudes(),
        // El administrador ve ademas TODAS las solicitudes (solo lectura).
        esAdmin ? apiClient.getTodasSolicitudes() : Promise.resolve({ solicitudes: [] }),
      ]);
      const val = (r) => (r.status === 'fulfilled' ? (r.value?.solicitudes || []) : []);
      const bandeja = val(rB), mias = val(rM), revisadas = val(rR);
      setTodas([...val(rT)].sort(porFecha));
      const f = { bandeja: rB.status === 'rejected', mias: rM.status === 'rejected', revisadas: rR.status === 'rejected' };
      setFallas(f);
      if (f.bandeja || f.mias || f.revisadas) {
        const msg = [rB, rM, rR].find(r => r.status === 'rejected')?.reason?.message || '';
        // Si falla "Por resolver" se avisa siempre: antes decia "No tienes nada
        // por resolver" y el jefe creia que no tenia pendientes.
        setError(/expirada|Sesi/i.test(msg) ? 'Sesión expirada. Refresque la página para volver a iniciar sesión.'
          : f.bandeja ? 'No se pudo cargar lo que le toca resolver. Pulse actualizar (arriba a la derecha).'
            : 'Parte de las solicitudes no se pudo cargar. Pulse actualizar (arriba a la derecha).');
      }
      const idsBandeja = new Set(bandeja.map(s => s.id));
      const idsMias = new Set(mias.map(s => s.id));
      const idsRevisadas = new Set(revisadas.map(s => s.id));
      const porId = new Map();
      [...bandeja, ...mias, ...revisadas].forEach(s => { if (!porId.has(s.id)) porId.set(s.id, s); });
      const yo = storedUser?.id;
      const hoy = ahoraLima();
      const visto = vistoRef.current;
      const tagged = [...porId.values()].map(s => {
        const { paso } = pasoActual(s);
        const puede = s.estado === ESTADOS.PENDIENTE && idsBandeja.has(s.id);
        const creadaMs = new Date(s.creado_en || s.fecha_solicitud || 0).getTime();
        return {
          ...s,
          // Lo que cambio desde la ultima vez que abrio la bandeja.
          _nuevo: tieneNovedad(s, visto, yo) || (puede && creadaMs > visto),
          _vence: s.estado === ESTADOS.PENDIENTE ? diasParaVencer(s, hoy) : null,
          _esMia: idsMias.has(s.id),
          _revisada: idsRevisadas.has(s.id),
          _puedeActuar: puede,
          _comoEncargado: puede && paso && paso.user_id && yo && Number(paso.user_id) !== Number(yo) && paso.nivel !== 4,
        };
      }).sort(porFecha);
      setLista(tagged);
      if (elegirPestana) {
        // Lo que me toca primero; si no hay, donde este lo mas reciente para mi.
        const revisadasN = tagged.filter(s => s._revisada && !s._esMia && !s._puedeActuar).length;
        setTab(tagged.some(s => s._puedeActuar) ? 'TOCA'
          : decide && revisadasN ? 'REVISADAS'
            : tagged.some(s => s._esMia) ? 'MIAS' : (decide ? 'TOCA' : 'MIAS'));
        setFiltro('');
      }
    } catch (e) {
      console.error('Error cargando solicitudes:', e);
      setError('No se pudieron cargar las solicitudes. Intente de nuevo.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setVista(vistaInicial);
      setExpandida(null); setObservacion(''); setError(''); setAviso('');
      storedUserRef.current = null;
      try {
        const raw = localStorage.getItem(claveVistas(storedUser));
        vistoRef.current = raw ? new Date(raw).getTime() : Infinity;
      } catch { vistoRef.current = Infinity; }
      cargar({ elegirPestana: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, vistaInicial]);

  // Al mostrar la bandeja se marcan las respuestas como vistas (limpia el badge).
  useEffect(() => {
    if (isOpen && vista === 'lista') window.dispatchEvent(new CustomEvent('solicitudes-bandeja-abierta'));
  }, [isOpen, vista]);

  const grupos = useMemo(() => ({
    // Lo que vence antes, primero: una solicitud vieja al fondo se cerraba sola por plazo.
    TOCA: lista.filter(s => s._puedeActuar).sort((a, b) => (a._vence ?? 999) - (b._vence ?? 999)),
    MIAS: lista.filter(s => s._esMia),
    REVISADAS: lista.filter(s => s._revisada && !s._esMia && !s._puedeActuar),
    TODAS: todas,
  }), [lista, todas]);

  if (!isOpen) return null;

  if (vista === 'registro') {
    return (
      <SolicitudesCambioTurno
        isOpen
        onClose={() => { if (vistaInicial === 'registro') { onClose(); return; } setVista('lista'); cargar(); }}
        onEnviado={() => { setVista('lista'); setAviso('Solicitud enviada. Puede seguir su avance en "Mis solicitudes".'); setTab('MIAS'); setFiltro(''); cargar(); }}
        hoja={hoja || ''} mes={mes} anio={anio} area={area}
        personal={personal} companeros={companeros} turnosMap={turnosMap} turnosTexto={turnosTexto} userName={userName}
      />
    );
  }

  const notificarCambio = () => {
    try { const ch = new BroadcastChannel('ocr_solicitudes'); ch.postMessage({ type: 'changed' }); ch.close(); } catch { /* sin BroadcastChannel */ }
    window.dispatchEvent(new CustomEvent('solicitud-aprobada'));
  };

  const procesar = async (sol, nuevoEstado) => {
    if (procesandoRef.current) return;
    const { idx, paso } = pasoActual(sol);
    // Quien decide deja SIEMPRE sus pormenores (al aprobar y al denegar); el
    // compañero solo explica si no acepta. El backend exige lo mismo.
    const exige = paso?.nivel !== 0 || nuevoEstado === ESTADOS.DESAPROBADO;
    if (exige && observacion.trim().length < 3) {
      setError(paso?.nivel === 0 ? 'Escriba por qué no acepta el intercambio (mínimo 3 caracteres).'
        : nuevoEstado === ESTADOS.APROBADO ? 'Escriba los pormenores de su aprobación (mínimo 3 caracteres).'
          : 'Escriba el motivo para denegar (mínimo 3 caracteres).');
      return;
    }
    procesandoRef.current = true;
    setProcesando(true); setError(''); setAviso('');
    try {
      if (nuevoEstado === ESTADOS.APROBADO) {
        const res = await apiClient.aprobarSolicitud(sol.id, { observaciones: observacion.trim(), password: clave || undefined });
        const final = res?.solicitud?.estado === ESTADOS.APROBADO;
        // Decir A QUIEN pasa: antes "pasa al siguiente nivel" y la solicitud
        // desaparecia de la vista sin saber donde quedo.
        const siguiente = (res?.solicitud?.cadena || sol.cadena || [])[idx + 1];
        setAviso(final ? 'Aprobada y aplicada: los turnos ya cambiaron en el rol.'
          : `${paso?.nivel === 0 ? 'Aceptó el intercambio' : 'Firmada y aprobada'}. Pasa a ${nombrePaso(siguiente)}${cargoDe(siguiente)}. Puede seguirla en "Revisadas por mí".`);
        if (final) onCambioAplicado?.();
      } else {
        await apiClient.rechazarSolicitud(sol.id, { motivo_rechazo: observacion.trim(), password: clave || undefined });
        setAviso(paso?.nivel === 0 ? 'No aceptó el intercambio. La solicitud se cerró.' : paso?.nivel === 4 ? 'Solicitud devuelta por problema técnico.' : 'Solicitud firmada y denegada. El solicitante ya puede ver el motivo.');
      }
      notificarCambio();
      setObservacion(''); setClave(''); setExpandida(null);
      await cargar();
    } catch (e) {
      setError(e.message || 'No se pudo procesar la solicitud.');
      setClave('');
    } finally {
      procesandoRef.current = false;
      setProcesando(false);
    }
  };

  const cancelarSolicitud = async (sol) => {
    if (procesandoRef.current) return;
    if (!window.confirm('¿Desea cancelar esta solicitud? Se avisará a quienes intervienen.')) return;
    procesandoRef.current = true;
    setProcesando(true); setError(''); setAviso('');
    try {
      await apiClient.cancelarSolicitud(sol.id, {});
      setAviso('Solicitud cancelada.');
      notificarCambio();
      await cargar();
    } catch (e) {
      setError(e.message || 'No se pudo cancelar.');
    } finally {
      procesandoRef.current = false;
      setProcesando(false);
    }
  };

  const pestanas = [
    { k: 'TOCA', label: 'Por resolver', icono: UserCheck, alerta: true },
    { k: 'MIAS', label: 'Mis solicitudes', corto: 'Mías', icono: Send, oculta: esAdmin },
    { k: 'REVISADAS', label: 'Revisadas por mí', corto: 'Revisadas', icono: CheckCircle2 },
    { k: 'TODAS', label: 'Todas', icono: Eye, oculta: !esAdmin },
  ].filter(p => !p.oculta);
  const soloLectura = tab === 'TODAS';
  const base = grupos[tab] || [];
  const conFiltro = tab !== 'TOCA';
  const actual = conFiltro && filtro ? base.filter(s => s.estado === filtro) : base;
  const fallaTab = (tab === 'TOCA' && fallas.bandeja) || (tab === 'MIAS' && fallas.mias) || (tab === 'REVISADAS' && fallas.revisadas);
  const urgentes = grupos.TOCA.filter(s => s._vence !== null && s._vence <= 1).length;
  // El lector puro solo consulta; con la potestad de "ver otras areas" sobre
  // su rol de usuario sigue pidiendo sus cambios.
  const puedeSolicitar = !esAdmin && (userRol !== 6 || storedUser?.puedeSolicitar === true);
  const subtitulo = esAdmin ? 'Administrador · supervisa y cierra cuando no hay Dirección'
    : esDireccion ? 'Dirección · decide por todas las áreas'
      : NIVEL_LABELS_APP[userRol] && userRol !== 0 ? `${NIVEL_LABELS_APP[userRol]} · ${storedUser?.nombre || userName}` : (storedUser?.nombre || userName);

  return (
    <ModalBase
      onClose={onClose}
      titulo="Bandeja de solicitudes"
      subtitulo={subtitulo}
      icono={Inbox}
      ancho="sm:max-w-3xl"
      pantallaCompleta
      z="z-[300]"
      cuerpoClassName="p-0"
      fondoCuerpo="bg-slate-50"
      accionesCabecera={(
        <button type="button" onClick={() => cargar()} disabled={cargando} aria-label="Actualizar"
          className="w-10 h-10 grid place-items-center rounded-full hover:bg-white/15 active:bg-white/25 disabled:opacity-50">
          <RefreshCw className={`h-5 w-5 ${cargando ? 'animate-spin' : ''}`} />
        </button>
      )}
      pie={puedeSolicitar ? (
        <button type="button" onClick={() => setVista('registro')} className={`${claseBotonPrimario} w-full`} style={{ backgroundColor: COLOR_PRIMARIO }}>
          <Calendar className="w-5 h-5" /> Solicitar un cambio de turno
        </button>
      ) : null}
    >
      <div className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 px-3 py-2.5 backdrop-blur sm:px-5 space-y-2">
        <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${pestanas.length}, minmax(0, 1fr))` }} role="tablist">
          {pestanas.map(p => {
            const n = grupos[p.k].length;
            const activo = tab === p.k;
            const Icono = p.icono;
            return (
              <button key={p.k} type="button" role="tab" aria-selected={activo}
                onClick={() => { setTab(p.k); setFiltro(''); setExpandida(null); }}
                className={`min-w-0 rounded-xl px-2 py-2 text-left transition ${activo ? 'bg-white shadow-sm ring-1 ring-slate-300' : 'hover:bg-white/70'}`}>
                <span className={`flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide ${activo ? 'text-slate-700' : 'text-slate-500'}`}>
                  <Icono className="h-3.5 w-3.5 flex-shrink-0" /><span className="truncate sm:hidden">{p.corto || p.label}</span><span className="hidden truncate sm:inline">{p.label}</span>
                </span>
                <span className={`mt-0.5 block text-[20px] font-extrabold leading-none tabular-nums ${p.alerta && n ? 'text-amber-700' : activo ? 'text-slate-900' : 'text-slate-400'}`}>{n}</span>
              </button>
            );
          })}
        </div>
        {conFiltro && base.length > 0 && (
          <div className="flex gap-1.5 overflow-x-auto scrollbar-none" role="group" aria-label="Filtrar por estado">
            {FILTROS_ESTADO.map(f => {
              const n = f.k ? base.filter(s => s.estado === f.k).length : base.length;
              if (f.k && !n) return null;
              return (
                <button key={f.k || 'todas'} type="button" aria-pressed={filtro === f.k} onClick={() => setFiltro(f.k)}
                  className={`flex-shrink-0 h-8 px-3 rounded-full text-[12px] font-bold ${filtro === f.k ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>
                  {f.label} <span className="opacity-60">{n}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="space-y-2.5 p-3 sm:p-5">
        {aviso && (
          <div role="status" className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[13px] font-semibold text-emerald-800">
            <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0" /><span className="flex-1">{aviso}</span>
          </div>
        )}
        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] font-semibold text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" /><span className="flex-1">{error}</span>
            {/expirada/i.test(error)
              ? <button type="button" onClick={() => window.location.reload()} className="underline">Refrescar</button>
              : <button type="button" onClick={() => cargar()} className="underline">Reintentar</button>}
          </div>
        )}
        {tab === 'TOCA' && urgentes > 0 && (
          <p className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-semibold text-red-800">
            <Clock className="h-4 w-4 flex-shrink-0" />
            {urgentes === 1 ? 'Una solicitud vence hoy o mañana' : `${urgentes} solicitudes vencen hoy o mañana`}: si no se decide a tiempo se cierra sola.
          </p>
        )}
        {soloLectura && actual.length > 0 && (
          <p className="flex items-start gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[12px] text-slate-500">
            <Info className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
            Todas las solicitudes registradas, solo para consulta. Para registrar en el rol use "Por resolver".
          </p>
        )}

        {cargando && !lista.length && !todas.length ? (
          <div className="space-y-2.5" aria-busy="true">
            {[0, 1, 2].map(i => <div key={i} className="h-[92px] animate-pulse rounded-2xl border border-slate-200 bg-white" />)}
          </div>
        ) : actual.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-14 text-center">
            <div className="mb-3 grid h-14 w-14 place-items-center rounded-2xl border border-slate-200 bg-white"><Inbox className="h-7 w-7 text-slate-300" /></div>
            <p className="text-[14px] font-bold text-slate-700">{fallaTab ? 'No se pudo comprobar' : filtro ? 'Nada con ese estado' : VACIO[tab][0]}</p>
            <p className="mt-1 max-w-sm text-[13px] text-slate-500">{fallaTab ? 'Pulse actualizar para volver a intentarlo.' : filtro ? 'Elija otro filtro.' : VACIO[tab][1]}</p>
            {tab === 'TOCA' && !fallaTab && grupos.REVISADAS.length > 0 && (
              <button type="button" onClick={() => setTab('REVISADAS')} className="mt-3 text-[13px] font-bold text-emerald-700 underline">
                Ver las {grupos.REVISADAS.length} que ya revisó
              </button>
            )}
          </div>
        ) : (
          actual.map(s => (
            <Tarjeta key={s.id} s={s} abierta={expandida === s.id} soloLectura={soloLectura} procesando={procesando}
              onToggle={() => { setExpandida(expandida === s.id ? null : s.id); setObservacion(''); setClave(''); setError(''); }}
              onCancelar={cancelarSolicitud}
              decision={(
                <PanelDecision s={s} observacion={observacion} setObservacion={setObservacion} clave={clave} setClave={setClave}
                  procesando={procesando} onProcesar={procesar} />
              )} />
          ))
        )}

        <p className="flex items-start gap-1.5 pt-2 text-[12px] text-slate-400">
          <Info className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
          Conducto regular: compañero (si es intercambio) → Jefe de Área → Jefe de Departamento → Jefe de División → Dirección. La aprobación de Dirección firma y aplica el cambio al rol (sin Dirección, lo cierra el Administrador).
        </p>
      </div>
    </ModalBase>
  );
};

export default ModalSolicitudCambioTurno;
