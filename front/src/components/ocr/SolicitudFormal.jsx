// src/components/ocr/SolicitudFormal.jsx
// La solicitud de cambio de turno redactada como documento formal (formato de
// solicitud de la PNP: SOLICITO / SEÑOR / cuerpo / POR LO EXPUESTO).
// Es lo PRIMERO que ve quien decide: quien pide, que pide y por que.
// Mismo texto y estructura que el PDF (ConstanciaSolicitudPDF).
import React from 'react';
import { ShieldCheck, ArrowRight, ArrowLeftRight } from 'lucide-react';
import { MESES, TURNO_MAP } from './constantes';

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const HOSPITAL = 'Hospital Regional Policial Arequipa';

/** Codigo de verificacion legible: 16 primeros hex de la huella SHA-256, en grupos de 4. */
export const codigoVerificacion = (hash) => (hash ? hash.slice(0, 16).toUpperCase().match(/.{4}/g).join('-') : '');

const nombreTurno = (codigo, texto) => {
  if (texto && String(texto).trim()) return String(texto).trim().toUpperCase();
  if (!codigo || codigo === 'S/T') return 'SIN TURNO';
  return TURNO_MAP[codigo]?.nombre || codigo;
};

// 24 h: sin "a. m." que deja doble punto al cerrar la frase.
const fechaLarga = (iso) => {
  const f = new Date(iso);
  if (isNaN(f.getTime())) return '';
  return f.toLocaleString('es-PE', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Lima' });
};

export const fechaDia = (s, dia) =>
  `${DIAS[new Date(s.anio, (s.mes || 1) - 1, dia).getDay()]} ${dia} de ${MESES[(s.mes || 1) - 1]?.toLowerCase()}`;
export const apellidos = (nombre) => (nombre || '').split(',')[0].trim();
export { nombreTurno };
/** "S2 PNP MAMANI CONDORI, ROSA": grado (si lo hay) + nombre. */
export const conGrado = (p) => [String(p?.grado || '').trim(), p?.nombre || ''].filter(Boolean).join(' ');

/**
 * Intercambio leido dia por dia: que deja y que toma cada efectivo.
 * `cruce`: ese dia cada uno toma exactamente el turno que deja el otro.
 */
export const filasCruce = (a, b) => {
  const da = new Map((a?.cambios || []).map(c => [Number(c.dia), c]));
  const db = new Map((b?.cambios || []).map(c => [Number(c.dia), c]));
  return [...new Set([...da.keys(), ...db.keys()])].sort((x, y) => x - y).map(dia => {
    const ca = da.get(dia) || null;
    const cb = db.get(dia) || null;
    const cruce = !!(ca && cb && ca.turno_nuevo === cb.turno_actual && cb.turno_nuevo === ca.turno_actual);
    return { dia, a: ca, b: cb, cruce };
  });
};

const celda = 'border-b border-slate-200 px-2 py-1.5';
const rotulo = 'text-[10.5px] font-semibold uppercase tracking-[0.14em] text-slate-500';

const cabecera = 'bg-slate-50 text-left text-[10.5px] font-semibold uppercase tracking-wider text-slate-500';

/** Cambio individual: fecha, turno programado y solicitado. */
const Detalle = ({ s, p }) => (
  <div className="mt-2 overflow-x-auto rounded-lg ring-1 ring-slate-200">
    <table className="w-full border-collapse text-[12.5px]">
      <thead>
        <tr className={cabecera}>
          <th className={celda}>Fecha</th>
          <th className={celda}>Turno programado</th>
          <th className={celda}>Turno solicitado</th>
        </tr>
      </thead>
      <tbody className="[&>tr:last-child>td]:border-b-0">
        {(p.cambios || []).map((c, i) => (
          <tr key={i}>
            <td className={celda}>{fechaDia(s, c.dia)}</td>
            <td className={celda}>{nombreTurno(c.turno_actual, c.turno_actual_nombre)}</td>
            <td className={`${celda} font-semibold text-[#188C5D]`}>{nombreTurno(c.turno_nuevo, c.turno_nuevo_nombre)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/** "MAÑANA → 12 HRS N": lo que deja y lo que toma ese dia. */
const Paso = ({ c }) => (c ? (
  <span className="inline-flex flex-wrap items-center gap-x-1.5">
    <span className="text-slate-500">{nombreTurno(c.turno_actual, c.turno_actual_nombre)}</span>
    <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" aria-label="pasa a" />
    <span className="font-semibold text-[#188C5D]">{nombreTurno(c.turno_nuevo, c.turno_nuevo_nombre)}</span>
  </span>
) : <span className="text-slate-300">— sin cambio</span>);

/** Intercambio en cruz: una fila por dia, una columna por efectivo. */
const DetalleCruce = ({ s, a, b }) => (
  <div className="mt-2 overflow-x-auto rounded-lg ring-1 ring-slate-200">
    <table className="w-full border-collapse text-[12.5px]">
      <thead>
        <tr className={cabecera}>
          <th className={celda}>Fecha</th>
          <th className={celda}>{apellidos(a.nombre)} <span className="font-medium normal-case tracking-normal text-slate-400">· solicitante</span></th>
          <th className={celda}>{apellidos(b.nombre)} <span className="font-medium normal-case tracking-normal text-slate-400">· compañero(a)</span></th>
        </tr>
      </thead>
      <tbody className="[&>tr:last-child>td]:border-b-0">
        {filasCruce(a, b).map(f => (
          <tr key={f.dia}>
            <td className={celda}>
              {fechaDia(s, f.dia)}
              {f.cruce && (
                <span className="ml-1.5 inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1 py-px align-middle text-[10px] font-semibold text-emerald-700">
                  <ArrowLeftRight className="h-2.5 w-2.5" aria-hidden="true" /> cruzado
                </span>
              )}
            </td>
            <td className={celda}><Paso c={f.a} /></td>
            <td className={celda}><Paso c={f.b} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/**
 * `borrador`: antes de enviar (aun sin N° ni fecha de registro).
 * `editorMotivo`: campo para escribir el motivo en su lugar del documento.
 */
const SolicitudFormal = ({ s, borrador = false, editorMotivo = null }) => {
  const participantes = s.participantes || [];
  const [sol, comp] = participantes;
  const intercambio = s.tipo_cambio?.includes('INTERCAMBIO') && comp;
  // Se dirige al Director: es quien aprueba en ultima instancia. Con varios
  // integrantes en Direccion el backend junta nombres con " / ": va el cargo.
  const dir = (s.cadena || []).find(c => c.nivel === 7);
  const director = dir?.nombre && dir.nombre !== 'Dirección' && !dir.nombre.includes(' / ') ? dir.nombre : '';
  const mes = `${MESES[(s.mes || 1) - 1]?.toLowerCase()} de ${s.anio}`;
  // Grado: el de la cuenta o, si esta vacio, el del rol (participante).
  const quien = conGrado({ grado: s.solicitante_grado || sol?.grado, nombre: s.solicitante_nombre || sol?.nombre });
  const fecha = fechaLarga(s.creado_en || s.fecha_solicitud);

  return (
    <article
      aria-label="Solicitud"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white text-[13.5px] leading-relaxed text-slate-700 shadow-sm"
      style={{ fontFamily: "'Inter', ui-sans-serif, system-ui, 'Segoe UI', sans-serif", fontFeatureSettings: "'tnum', 'cv11'" }}
    >
      <div className="h-1 bg-[#188C5D]" />
      <div className="px-4 py-5 sm:px-7 sm:py-6">
        <header className="flex flex-wrap items-end justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-slate-500">{HOSPITAL}</p>
            <p className="text-[20px] font-bold tracking-tight text-slate-900">Solicitud</p>
          </div>
          {s.id && <p className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold uppercase text-slate-600">N° {s.id}</p>}
        </header>

        <dl className="mt-4 grid gap-x-4 gap-y-2 sm:grid-cols-[6.5rem_1fr]">
          <dt className={rotulo}>Solicito</dt>
          <dd className="font-semibold text-slate-900">{intercambio ? 'Intercambio' : 'Cambio'} de turno de servicio · Rol de {mes}</dd>
          <dt className={rotulo}>Señor</dt>
          <dd>
            {director && <span className="block font-semibold uppercase text-slate-900">{director}</span>}
            <span className={director ? 'text-[12.5px] text-slate-600' : 'font-semibold text-slate-900'}>Director del {HOSPITAL}</span>
          </dd>
        </dl>

        <p className="mt-5 text-justify">
          Yo, <b className="text-slate-900">{quien}</b>{sol?.dni ? <>, identificado(a) con DNI N° <b className="text-slate-900">{sol.dni}</b></> : null}, en servicio en {sol?.area || s.area_solicitante || 'la unidad'}, ante Ud. con el debido respeto me presento y expongo:
        </p>

        {/* Primero el motivo; despues lo que se pide y su detalle. */}
        <p className={`mt-4 ${rotulo}`}>Motivo</p>
        {editorMotivo || <p className="mt-1 whitespace-pre-wrap text-justify">{s.motivo || '—'}</p>}
        {s.pormenores && (
          <>
            <p className={`mt-3 ${rotulo}`}>Pormenores</p>
            <p className="mt-1 whitespace-pre-wrap text-justify">{s.pormenores}</p>
          </>
        )}

        <p className="mt-4 text-justify">
          Que, por el motivo expuesto, solicito se sirva autorizar el cambio de mi turno de servicio programado en el rol del mes de {mes}
          {intercambio
            ? <>, con <b className="text-slate-900">{conGrado(comp)}</b>{comp.dni ? `, identificado(a) con DNI N° ${comp.dni}` : ''}{comp.area ? `, en servicio en ${comp.area}` : ''}, con quien se realizará el cambio de turno, según el siguiente detalle:</>
            : ', según el siguiente detalle:'}
        </p>
        {intercambio ? <DetalleCruce s={s} a={sol} b={comp} /> : sol && <Detalle s={s} p={sol} />}

        <p className={`mt-4 ${rotulo}`}>Por lo expuesto</p>
        <p className="mt-1 text-justify">Pido a Ud. acceder a mi solicitud por ser de justicia.</p>

        {/* Sin linea de firma: se presenta con la sesion del solicitante y cada
            aprobacion lleva su propia firma electronica en el historial. */}
        <footer className="mt-6 flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2.5">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#188C5D]" aria-hidden="true" />
          <div className="min-w-0 text-[12px] leading-snug">
            <p className="font-semibold text-slate-900">{borrador ? 'Se presentará electrónicamente' : 'Presentada electrónicamente'} por {quien}{sol?.dni ? ` · DNI ${sol.dni}` : ''}</p>
            <p className="mt-0.5 text-slate-600">
              {borrador ? 'Al pulsar "Enviar solicitud" quedará registrada con la fecha y hora del envío. ' : fecha ? `Arequipa, ${fecha}. ` : ''}No requiere firma manuscrita: cada aprobación queda firmada electrónicamente en el sistema.
            </p>
          </div>
        </footer>
      </div>
    </article>
  );
};

export default SolicitudFormal;
