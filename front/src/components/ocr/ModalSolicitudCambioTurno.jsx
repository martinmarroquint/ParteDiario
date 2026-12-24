// src/components/ocr/ModalSolicitudCambioTurno.jsx
// BANDEJA DE SOLICITUDES DE CAMBIO DE TURNO — v3
// Conducto regular: conformidad del compañero (intercambios) -> Jefe de Area
// -> Jefe de Departamento -> Jefe de Division -> Direccion (decide) ->
// Administrador (solo registra en el rol). Jefes y Direccion FIRMAN con su
// contraseña: cada decision queda sellada y se puede verificar.
// Cada quien ve en "Te toca" solo lo que debe resolver ahora; un jefe ausente
// puede tener un ENCARGADO temporal (lo asigna el administrador).
import React, { useState, useEffect, useRef } from 'react';
import {
  Inbox, RefreshCw, Loader2, ChevronDown, Shield, AlertCircle, Check, Ban,
  Calendar, ArrowRight, CheckCircle2, XCircle, Clock, Handshake, Info,
  PenLine, ShieldCheck, FileDown, Undo2,
} from 'lucide-react';
import { COLOR_PRIMARIO, MESES, TURNO_MAP } from './constantes';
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

/** Texto de una entrada del historial. */
const textoAccion = (h) => {
  const a = accionDe(h);
  if (a === 'CANCELADO') return 'Cancelada';
  if (h.registro) return 'Registró en el rol';
  if (h.devolucion_tecnica) return 'Devolvió por problema técnico';
  if (h.nivel === 0) return a === 'APROBADO' ? 'Aceptó el intercambio' : 'No aceptó el intercambio';
  return a === 'APROBADO' ? 'Aprobó' : 'Denegó';
};

/** Verificacion de firmas + constancia PDF (carga diferida del generador). */
const BloqueFirmas = ({ s }) => {
  const [estado, setEstado] = useState({ cargando: false, datos: null, error: '' });
  const [generando, setGenerando] = useState(false);
  const hayFirmas = (s.historial || []).some(h => h.firma);
  if (!hayFirmas) return null;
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
    <div className="rounded-xl border border-slate-100 p-3 space-y-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={verificar} disabled={estado.cargando}
          className="h-9 px-3 rounded-lg border border-slate-200 text-[12px] font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 disabled:opacity-50">
          {estado.cargando ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} Verificar firmas
        </button>
        <button type="button" onClick={constancia} disabled={generando}
          className="h-9 px-3 rounded-lg border border-slate-200 text-[12px] font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 disabled:opacity-50">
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

const accionDe = (h) => h.accion || h.estado;

/** Paso de la cadena que debe actuar ahora (por posicion, como el backend). */
const pasoActual = (s) => {
  const aprobados = (s.historial || []).filter(h => accionDe(h) === 'APROBADO').length;
  return { idx: aprobados, paso: (s.cadena || [])[aprobados] || null };
};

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

const formatearFecha = (iso) => {
  if (!iso) return '';
  const f = new Date(iso);
  return isNaN(f.getTime()) ? iso : f.toLocaleString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

/* ============================================================
   TARJETA
   ============================================================ */
const Tarjeta = ({ s, abierta, observacion, setObservacion, clave, setClave, procesando, onToggle, onProcesar, onCancelar, soloLectura = false }) => {
  const meta = ESTADOS_META[s.estado] || ESTADOS_META[ESTADOS.PENDIENTE];
  const participantes = s.participantes || [];
  const cadena = s.cadena || [];
  const historial = s.historial || [];
  const { idx: idxActual, paso } = pasoActual(s);
  const esConformidad = paso?.nivel === 0;
  const esRegistro = paso?.nivel === 4; // la oficina solo registra
  const pideFirma = NIVELES_CON_FIRMA.includes(paso?.nivel);
  const ultimoRechazo = [...historial].reverse().find(h => accionDe(h) === 'DESAPROBADO');
  const dias = [...new Set(participantes.flatMap(p => (p.cambios || []).map(c => c.dia)))].sort((a, b) => a - b);
  const resumen = participantes.map(p => p.nombre).filter(Boolean).join(' ⇄ ') || 'Sin trabajadores';

  return (
    <div className={`rounded-2xl border bg-white transition ${abierta ? 'border-slate-300 shadow-sm' : s._puedeActuar ? 'border-amber-200' : 'border-slate-200'}`}>
      <button type="button" onClick={onToggle} aria-expanded={abierta} className="flex w-full items-center gap-3 px-3.5 py-3 text-left">
        <span className={`w-10 h-10 rounded-xl grid place-items-center flex-shrink-0 ${s.tipo_cambio?.includes('INTERCAMBIO') ? 'bg-sky-50 text-sky-600' : 'bg-slate-100 text-slate-500'}`}>
          {s.tipo_cambio?.includes('INTERCAMBIO') ? <Handshake className="w-5 h-5" /> : <Calendar className="w-5 h-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[14px] sm:text-[13px] font-bold text-slate-900 leading-tight min-w-0">
            {s._nuevo && <span className="flex-shrink-0 rounded bg-sky-600 px-1.5 py-px text-[10px] font-extrabold uppercase tracking-wide text-white">Nuevo</span>}
            <span className="truncate">{resumen}</span>
          </p>
          <p className="text-[12px] text-slate-500 truncate mt-0.5">
            {dias.length ? `Día${dias.length > 1 ? 's' : ''} ${dias.join(', ')} · ` : ''}{MESES[(s.mes || 1) - 1]} {s.anio}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1 flex-shrink-0">
          {s.estado === ESTADOS.PENDIENTE && <ChipVence dias={s._vence} />}
          {s._puedeActuar && !soloLectura
            ? <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">Te toca</span>
            : <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${meta.cls}`}>{meta.etiqueta}</span>}
          <ChevronDown className={`h-4 w-4 text-slate-300 transition-transform ${abierta ? 'rotate-180' : ''}`} aria-hidden="true" />
        </div>
      </button>

      {abierta && (
        <div className="space-y-3 border-t border-slate-100 px-3.5 pb-3.5 pt-3">
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ['Solicitante', s.solicitante_nombre || '-'],
              ['Tipo', s.tipo_cambio || '-'],
              ['Área', s.area_solicitante || '-'],
              ['Registrada', formatearFecha(s.fecha_solicitud) || '-'],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-slate-50 px-3 py-2 min-w-0">
                <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{k}</dt>
                <dd className="text-[12px] font-semibold text-slate-700 truncate">{v}</dd>
              </div>
            ))}
          </dl>

          <div className="space-y-2">
            {participantes.map((p, i) => (
              <div key={i} className="rounded-xl border border-slate-100 p-3">
                <p className="text-[13px] font-bold text-slate-800 mb-1.5">{p.nombre}</p>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                  {(p.cambios || []).map((c, ci) => (
                    <span key={ci} className="inline-flex items-center gap-1.5 text-[12px] text-slate-600">
                      Día {c.dia}: <ChipTurno codigo={c.turno_actual} /><ArrowRight className="h-3.5 w-3.5 text-slate-300" /><ChipTurno codigo={c.turno_nuevo} />
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-xl bg-slate-50 px-3 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-0.5">Motivo</p>
            <p className="text-[13px] text-slate-700 whitespace-pre-wrap">{s.motivo || '-'}</p>
            {s.pormenores && <p className="text-[12px] text-slate-500 mt-1.5 whitespace-pre-wrap">{s.pormenores}</p>}
          </div>

          {cadena.length > 0 && (
            <div className="rounded-xl border border-slate-100 p-3">
              <p className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                <Shield className="h-3.5 w-3.5" /> Conducto regular
              </p>
              <ol className="space-y-1.5">
                {cadena.map((c, i) => {
                  const h = historial.filter(x => accionDe(x) === 'APROBADO')[i];
                  const aprobado = i < idxActual;
                  const rechazado = !!ultimoRechazo && s.estado === ESTADOS.DESAPROBADO && i === idxActual;
                  const actual = s.estado === ESTADOS.PENDIENTE && i === idxActual;
                  return (
                    <li key={i} className="flex items-start gap-2.5">
                      <span className={`mt-0.5 w-5 h-5 rounded-full grid place-items-center flex-shrink-0 text-[10px] font-bold ${
                        rechazado ? 'bg-red-100 text-red-700' : aprobado ? 'bg-emerald-100 text-emerald-700' : actual ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-400'}`}>
                        {rechazado ? <XCircle className="w-3.5 h-3.5" /> : aprobado ? <Check className="w-3 h-3" strokeWidth={3} /> : actual ? <Clock className="w-3 h-3" /> : i + 1}
                      </span>
                      <span className="min-w-0 text-[12px] leading-snug">
                        <span className={`font-semibold ${actual ? 'text-amber-800' : 'text-slate-700'}`}>{c.nombre}</span>
                        <span className="text-slate-400"> · {NIVEL_LABELS_APP[c.nivel] || `Nivel ${c.nivel}`}</span>
                        {aprobado && h?.encargado_de && <span className="block text-[11px] text-sky-700">Validó {h.aprobador_nombre} como encargado</span>}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          {historial.length > 0 && (
            <div className="rounded-xl border border-slate-100 p-3">
              <p className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-400"><Clock className="h-3.5 w-3.5" /> Historial</p>
              <ul className="space-y-2">
                {historial.map((h, i) => {
                  const ok = accionDe(h) === 'APROBADO';
                  const cancelado = accionDe(h) === 'CANCELADO';
                  return (
                    <li key={i} className="text-[12px]">
                      <p className={`font-semibold ${ok ? 'text-emerald-800' : cancelado ? 'text-slate-600' : 'text-red-800'}`}>
                        {textoAccion(h)}
                        {' — '}{h.aprobador_nombre || '-'}
                        {h.encargado_de ? ` (encargado de ${h.encargado_de})` : ''}
                      </p>
                      <p className="text-[11px] text-slate-400">{NIVEL_LABELS_APP[h.nivel] || ''}{NIVEL_LABELS_APP[h.nivel] ? ' · ' : ''}{formatearFecha(h.fecha)}</p>
                      {h.observaciones && <p className="mt-0.5 text-slate-600 italic">“{h.observaciones}”</p>}
                      {h.firma && (
                        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                          <PenLine className="h-3 w-3" /> Firma electrónica {h.firma.metodo === 'contraseña' ? 'con contraseña' : 'con sesión'} · <span className="font-mono font-semibold">{h.firma.codigo}</span>
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {s.estado === ESTADOS.PENDIENTE && s._puedeActuar && !soloLectura && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 space-y-2.5">
              <p className="text-[13px] font-semibold text-amber-900">
                {esConformidad
                  ? `${s.solicitante_nombre} propone este intercambio contigo. ¿Lo aceptas?`
                  : esRegistro
                    ? 'Dirección ya decidió. Registre el cambio en el rol, o devuélvalo solo si hay un problema técnico (por ejemplo, el turno ya cambió).'
                    : `Te toca como ${NIVEL_LABELS_APP[paso?.nivel] || 'revisor'}${s._comoEncargado ? ` (encargado de ${paso?.nombre})` : ''}.`}
              </p>
              <label className="block">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  {esRegistro ? 'Motivo técnico' : 'Observación'} <span className="normal-case font-medium text-slate-400">(obligatoria si {esConformidad ? 'no aceptas' : esRegistro ? 'la devuelves' : 'deniegas'})</span>
                </span>
                <textarea value={observacion} onChange={e => setObservacion(e.target.value)} rows={2}
                  placeholder={esConformidad ? 'Opcional si aceptas' : esRegistro ? 'Solo si la devuelve' : 'Detalle de la revisión'}
                  className="mt-1 w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-[14px] sm:text-[13px] focus:outline-none focus:ring-2 focus:ring-emerald-500/25" />
              </label>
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
                <button type="button" onClick={() => onProcesar(s, ESTADOS.DESAPROBADO)} disabled={procesando || (pideFirma && !clave)}
                  className={`${claseBotonSecundario} !bg-white border border-red-200 !text-red-600 hover:!bg-red-50`}>
                  {procesando ? <Loader2 className="h-4 w-4 animate-spin" /> : esRegistro ? <Undo2 className="h-4 w-4" /> : <Ban className="h-4 w-4" />}
                  {esConformidad ? 'No acepto' : esRegistro ? 'Devolver (problema técnico)' : 'Firmar y denegar'}
                </button>
                <button type="button" onClick={() => onProcesar(s, ESTADOS.APROBADO)} disabled={procesando || (pideFirma && !clave)}
                  className={claseBotonPrimario} style={{ backgroundColor: COLOR_PRIMARIO }}>
                  {procesando ? <Loader2 className="h-4 w-4 animate-spin" /> : pideFirma ? <PenLine className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                  {esConformidad ? 'Acepto el intercambio' : esRegistro ? 'Registrar en el rol' : 'Firmar y aprobar'}
                </button>
              </div>
            </div>
          )}

          {s.estado === ESTADOS.PENDIENTE && (!s._puedeActuar || soloLectura) && paso && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-[12px] font-semibold text-amber-800">
              {paso.nivel === 0 ? `Esperando que ${paso.nombre} acepte el intercambio.` : `Esperando a ${paso.nombre} (${NIVEL_LABELS_APP[paso.nivel] || `nivel ${paso.nivel}`}).`}
            </p>
          )}

          {s.estado === ESTADOS.PENDIENTE && s._esMia && !soloLectura && (
            <div className="flex justify-end">
              <button type="button" onClick={() => onCancelar(s)} disabled={procesando}
                className="h-10 px-3.5 rounded-xl border border-slate-200 text-[13px] font-bold text-red-600 hover:bg-red-50 flex items-center gap-1.5 disabled:opacity-50">
                <Ban className="h-4 w-4" /> Cancelar mi solicitud
              </button>
            </div>
          )}

          {s.estado !== ESTADOS.PENDIENTE && (
            <div className={`rounded-xl px-3 py-2.5 text-[13px] ${s.estado === ESTADOS.APROBADO ? 'bg-emerald-50 text-emerald-800' : s.estado === ESTADOS.CANCELADO ? 'bg-slate-50 text-slate-600' : 'bg-red-50 text-red-800'}`}>
              <p className="font-bold">{s.estado === ESTADOS.APROBADO ? 'Aprobada: los cambios ya están en el rol.' : s.estado === ESTADOS.CANCELADO ? 'Cancelada por el solicitante.' : ultimoRechazo?.devolucion_tecnica ? 'Devuelta por la oficina (problema técnico)' : 'Denegada'}</p>
              {s.estado === ESTADOS.DESAPROBADO && ultimoRechazo?.observaciones && <p className="mt-0.5">{ultimoRechazo.observaciones}</p>}
            </div>
          )}

          <BloqueFirmas s={s} />

          {/* Codigo de la solicitud (para seguimiento). Antes iba en la cabecera
              como "#faa04c3e" y, cortado, parecia un codigo de color. */}
          {s.id && <p className="text-right text-[11px] text-slate-400">Código de solicitud: <span className="font-mono font-semibold uppercase">{s.id}</span></p>}
        </div>
      )}
    </div>
  );
};

/* ============================================================
   COMPONENTE PRINCIPAL
   ============================================================ */
const PESTANAS = [
  { k: 'TOCA', label: 'Te toca' },
  { k: ESTADOS.PENDIENTE, label: 'En curso' },
  { k: ESTADOS.APROBADO, label: 'Aprobadas' },
  { k: ESTADOS.DESAPROBADO, label: 'Desaprobadas' },
  { k: ESTADOS.CANCELADO, label: 'Canceladas' },
];
// Solo administrador: todas las solicitudes registradas, para ver.
const PESTANA_TODAS = { k: 'TODAS', label: 'Todas' };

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
  const userRol = storedUser?.rol_principal ?? (storedUser?.roles?.length ? Math.max(...storedUser.roles) : userRolProp);

  const [vista, setVista] = useState('lista');
  const [lista, setLista] = useState([]);
  const [todas, setTodas] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [tab, setTab] = useState('TOCA');
  const [expandida, setExpandida] = useState(null);
  const [observacion, setObservacion] = useState('');
  const [clave, setClave] = useState(''); // contraseña de firma (no se guarda)
  const [procesando, setProcesando] = useState(false);
  const procesandoRef = useRef(false);
  const [fallaBandeja, setFallaBandeja] = useState(false);
  // Ultima vez que abrio la bandeja (antes de marcar todo como visto ahora).
  const vistoRef = useRef(Infinity);

  const cargar = async ({ elegirPestana = false } = {}) => {
    setCargando(true);
    setError('');
    try {
      const admin = userRol === 4;
      const [rB, rM, rR, rT] = await Promise.allSettled([
        apiClient.getBandejaSolicitudes(), apiClient.getSolicitudes(), apiClient.getRevisadasSolicitudes(),
        // El administrador ve ademas TODAS las solicitudes (solo lectura).
        admin ? apiClient.getTodasSolicitudes() : Promise.resolve({ solicitudes: [] }),
      ]);
      const val = (r) => (r.status === 'fulfilled' ? (r.value?.solicitudes || []) : []);
      const bandeja = val(rB), mias = val(rM), revisadas = val(rR);
      setTodas([...val(rT)].sort((a, b) => String(b.creado_en || b.fecha_solicitud).localeCompare(String(a.creado_en || a.fecha_solicitud))));
      setFallaBandeja(rB.status === 'rejected');
      if (rB.status === 'rejected' || rM.status === 'rejected') {
        const msg = rB.reason?.message || rM.reason?.message || '';
        // Si falla "Te toca" se avisa siempre: antes decia "No tienes nada por
        // resolver" y el jefe creia que no tenia pendientes.
        setError(/expirada|Sesi/i.test(msg) ? 'Sesión expirada. Refresque la página para volver a iniciar sesión.'
          : rB.status === 'rejected' ? 'No se pudo cargar lo que le toca resolver. Pulse actualizar (arriba a la derecha).'
            : 'No se pudieron cargar sus solicitudes. Pulse actualizar (arriba a la derecha).');
      }
      const idsBandeja = new Set(bandeja.map(s => s.id));
      const idsMias = new Set(mias.map(s => s.id));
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
          _puedeActuar: puede,
          _comoEncargado: puede && paso && paso.user_id && yo && Number(paso.user_id) !== Number(yo) && paso.nivel !== 4,
        };
      }).sort((a, b) => String(b.creado_en || b.fecha_solicitud).localeCompare(String(a.creado_en || a.fecha_solicitud)));
      setLista(tagged);
      if (elegirPestana) setTab(tagged.some(s => s._puedeActuar) ? 'TOCA' : ESTADOS.PENDIENTE);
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

  if (!isOpen) return null;

  if (vista === 'registro') {
    return (
      <SolicitudesCambioTurno
        isOpen
        onClose={() => { if (vistaInicial === 'registro') { onClose(); return; } setVista('lista'); cargar(); }}
        onEnviado={() => { setVista('lista'); setAviso('Solicitud enviada. Puedes seguir su avance en "En curso".'); setTab(ESTADOS.PENDIENTE); cargar(); }}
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
    const { paso } = pasoActual(sol);
    if (nuevoEstado === ESTADOS.DESAPROBADO && observacion.trim().length < 3) {
      setError(paso?.nivel === 0 ? 'Escribe por qué no aceptas el intercambio.' : (paso?.nivel === 4 ? 'Escriba el motivo técnico de la devolución (mínimo 3 caracteres).' : 'Escribe el motivo para denegar (mínimo 3 caracteres).'));
      return;
    }
    procesandoRef.current = true;
    setProcesando(true); setError(''); setAviso('');
    try {
      if (nuevoEstado === ESTADOS.APROBADO) {
        const res = await apiClient.aprobarSolicitud(sol.id, { observaciones: observacion.trim(), password: clave || undefined });
        const final = res?.solicitud?.estado === ESTADOS.APROBADO;
        setAviso(final ? 'Cambio registrado. Los cambios ya están en el rol.'
          : paso?.nivel === 0 ? 'Aceptaste el intercambio. Ahora pasa al jefe.' : 'Firmada y aprobada. Pasa al siguiente nivel del conducto regular.');
        if (final) onCambioAplicado?.();
      } else {
        await apiClient.rechazarSolicitud(sol.id, { motivo_rechazo: observacion.trim(), password: clave || undefined });
        setAviso(paso?.nivel === 0 ? 'No aceptaste el intercambio. La solicitud se cerró.' : paso?.nivel === 4 ? 'Solicitud devuelta por problema técnico.' : 'Solicitud firmada y denegada.');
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
    if (!window.confirm('¿Desea cancelar esta solicitud?')) return;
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

  const grupos = {
    // Lo que vence antes, primero: una solicitud vieja al fondo se cerraba sola por plazo.
    TOCA: lista.filter(s => s._puedeActuar).sort((a, b) => (a._vence ?? 999) - (b._vence ?? 999)),
    [ESTADOS.PENDIENTE]: lista.filter(s => s.estado === ESTADOS.PENDIENTE && !s._puedeActuar),
    [ESTADOS.APROBADO]: lista.filter(s => s.estado === ESTADOS.APROBADO),
    [ESTADOS.DESAPROBADO]: lista.filter(s => s.estado === ESTADOS.DESAPROBADO),
    [ESTADOS.CANCELADO]: lista.filter(s => s.estado === ESTADOS.CANCELADO),
    TODAS: todas,
  };
  const esAdmin = userRol === 4;
  const pestanas = esAdmin ? [...PESTANAS, PESTANA_TODAS] : PESTANAS;
  const actual = (tab === 'TODAS' && !esAdmin ? [] : grupos[tab]) || [];
  const soloLectura = tab === 'TODAS';
  // El lector puro solo consulta; con la potestad de "ver otras areas" sobre
  // su rol de usuario sigue pidiendo sus cambios.
  const puedeSolicitar = !esAdmin && (userRol !== 6 || storedUser?.puedeSolicitar === true);

  return (
    <ModalBase
      onClose={onClose}
      titulo="Solicitudes de cambio de turno"
      subtitulo={esAdmin ? 'Administrador · registra en el rol lo que decide Dirección' : (storedUser?.roles || []).map(Number).includes(7) ? 'Dirección' : NIVEL_LABELS_APP[userRol] || 'Mis solicitudes'}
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
      <div className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur border-b border-slate-200 px-3 sm:px-5 py-2.5">
        <div className="flex gap-1.5 overflow-x-auto scrollbar-none" role="tablist">
          {pestanas.map(p => {
            const n = grupos[p.k].length;
            const activo = tab === p.k;
            return (
              <button key={p.k} type="button" role="tab" aria-selected={activo} onClick={() => { setTab(p.k); setExpandida(null); }}
                className={`flex-shrink-0 h-9 px-3 rounded-full text-[13px] font-bold flex items-center gap-1.5 transition ${activo ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>
                {p.label}
                {n > 0 && <span className={`min-w-[20px] h-5 px-1 rounded-full grid place-items-center text-[11px] ${activo ? 'bg-white/20' : p.k === 'TOCA' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-500'}`}>{n}</span>}
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-3 sm:p-5 space-y-2.5">
        {aviso && (
          <div role="status" className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[13px] font-semibold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 flex-shrink-0 mt-0.5" /><span className="flex-1">{aviso}</span>
          </div>
        )}
        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] font-semibold text-red-700">
            <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" /><span className="flex-1">{error}</span>
            {/expirada/i.test(error) && <button type="button" onClick={() => window.location.reload()} className="underline">Refrescar</button>}
          </div>
        )}

        {cargando && !lista.length ? (
          <div className="space-y-2.5" aria-busy="true">
            {[0, 1, 2].map(i => <div key={i} className="h-[68px] rounded-2xl bg-white border border-slate-200 animate-pulse" />)}
          </div>
        ) : actual.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-14 text-center">
            <div className="w-14 h-14 rounded-2xl bg-white border border-slate-200 grid place-items-center mb-3"><Inbox className="h-7 w-7 text-slate-300" /></div>
            <p className="text-[14px] font-bold text-slate-700">{tab === 'TOCA' ? (fallaBandeja ? 'No se pudo comprobar' : 'No tienes nada por resolver') : 'Sin solicitudes'}</p>
            {tab === 'TOCA' && <p className="text-[13px] text-slate-500 mt-1">{fallaBandeja ? 'Pulse actualizar para volver a intentarlo.' : 'Aquí aparecen las solicitudes que esperan tu validación.'}</p>}
          </div>
        ) : (
          <>
          {soloLectura && (
            <p className="flex items-start gap-1.5 rounded-xl bg-white border border-slate-200 px-3 py-2 text-[12px] text-slate-500">
              <Info className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
              Todas las solicitudes registradas ({actual.length}), solo para consulta. Para validar use "Te toca".
            </p>
          )}
          {actual.map(s => (
            <Tarjeta key={s.id} s={s} abierta={expandida === s.id} soloLectura={soloLectura}
              observacion={observacion} setObservacion={setObservacion} clave={clave} setClave={setClave} procesando={procesando}
              onToggle={() => { setExpandida(expandida === s.id ? null : s.id); setObservacion(''); setClave(''); setError(''); }}
              onProcesar={procesar} onCancelar={cancelarSolicitud} />
          ))}
          </>
        )}

        <p className="flex items-start gap-1.5 pt-2 text-[12px] text-slate-400">
          <Info className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
          Conducto regular: compañero (si es intercambio) → Jefe de Área → Jefe de Departamento → Jefe de División → Dirección → Administrador (registra en el rol). Jefes y Dirección firman con su contraseña.
        </p>
      </div>
    </ModalBase>
  );
};

export default ModalSolicitudCambioTurno;
