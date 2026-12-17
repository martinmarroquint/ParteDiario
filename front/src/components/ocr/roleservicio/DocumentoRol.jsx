// src/components/ocr/roleservicio/DocumentoRol.jsx
// Contenido del ROL DE SERVICIO (cabecera + resumen + vehiculos + tabla).
// Compartido entre la vista publica (/?documento=rol) y el modal del sistema.

import React, { useEffect, useMemo, useState } from 'react';
import { Phone, Search, ShieldCheck } from 'lucide-react';
import apiClient from '../services/apiClient';
import { nombreHoja } from '../constantes';
import { personasDeGuardia, ETIQUETA_GUARDIA, telefonoLlamable } from '../guardia';
import { ausentesDelDia, TIPOS_AUSENCIA } from '../ausencias';

/**
 * Hoy en hora de Peru (America/Lima), sin depender de la zona del equipo:
 * { mes: 'DICIEMBRE' | 'ENERO 2027', dia: 13 }. El parte diario siempre
 * abre en este dia.
 */
export const hoyParteDiario = () => {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima', year: 'numeric', month: 'numeric', day: 'numeric',
  }).formatToParts(new Date());
  const v = (k) => Number(partes.find(p => p.type === k)?.value);
  return { mes: nombreHoja(v('month'), v('year')), dia: v('day') };
};

/**
 * Solo el administrador puede elegir otro dia del parte diario; el resto ve
 * unicamente el de HOY (el backend lo exige igual con 403).
 */
export const puedeVerOtrosDias = () => {
  try {
    const u = JSON.parse(localStorage.getItem('ocr_user_data') || 'null');
    if (!u) return false;
    return (Array.isArray(u.roles) && u.roles.map(Number).includes(4)) || Number(u.rol_principal) === 4;
  } catch {
    return false;
  }
};

/** true si `data` (respuesta de /rol-servicio) es el dia de hoy. */
export const esParteDeHoy = (data) => {
  if (!data) return false;
  const h = hoyParteDiario();
  return String(data.mes).toUpperCase() === h.mes && Number(data.dia) === h.dia;
};

// Respaldo si el backend no responde. La lista real sale de
// /rol-servicio/meses (incluye las pestanas nuevas: "ENERO 2027", ...).
export const MESES_LIBRO = ['JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];

/** Pestanas de mes que existen en el libro (publico, sin sesion). */
export function useMesesLibro() {
  const [meses, setMeses] = useState(MESES_LIBRO);
  useEffect(() => {
    let activo = true;
    apiClient.get('/rol-servicio/meses', {}, { _skipAuthRedirect: true, _timeout: 20000 })
      .then((r) => { if (activo && Array.isArray(r?.meses) && r.meses.length) setMeses(r.meses); })
      .catch(() => { /* se queda con el respaldo */ });
    return () => { activo = false; };
  }, []);
  return meses;
}

/** "NOVIEMBRE" -> "Noviembre 2026"; "ENERO 2027" -> "Enero 2027". */
export const etiquetaMesLibro = (hoja) => {
  const [m, a] = String(hoja || '').split(' ');
  return `${m.charAt(0)}${m.slice(1).toLowerCase()} ${a || '2026'}`;
};

// Anchos (%) de las 9 columnas de la tabla principal: N° CODIGO GRADO
// APELLIDOS AREA TURNO ENT SAL CELULAR — suman 100 para no desbordar.
const ANCHOS_COLUMNAS = [4, 7, 11, 24, 16, 12, 8, 8, 10];

// Formatea el header "vie-18sep" como "Vie 18 Sep"
export function formatearDia(header) {
  if (!header) return '';
  const partes = String(header).split('-');
  if (partes.length < 2) return header;
  const dia = partes[1].replace(/[^0-9]/g, '');
  const mes = partes[1].replace(/[0-9]/g, '');
  const semana = partes[0];
  const cortos = { lun: 'Lun', mar: 'Mar', mie: 'Mie', jue: 'Jue', vie: 'Vie', sab: 'Sab', dom: 'Dom' };
  const ms = { ene: 'Ene', feb: 'Feb', mar: 'Mar', abr: 'Abr', may: 'May', jun: 'Jun', jul: 'Jul', ago: 'Ago', sep: 'Sep', oct: 'Oct', nov: 'Nov', dic: 'Dic' };
  return `${cortos[semana] || semana} ${dia} ${ms[mes] || mes}`;
}

// ------------------------------------------------------------
// DE GUARDIA HOY: Oficial de permanencia y Clase de dia
// ------------------------------------------------------------
export const TarjetaGuardia = ({ filas = [] }) => {
  const guardia = personasDeGuardia(filas, f => f.turno);
  return (
    <section className="bg-white rounded-xl border border-gray-200 mb-4 overflow-hidden" aria-label="De guardia">
      <div className="px-3 py-2 border-b border-gray-100 bg-gray-50 flex items-center gap-2">
        <ShieldCheck className="w-4 h-4 text-emerald-600" />
        <p className="text-[11px] font-bold text-gray-600 uppercase tracking-wide">De guardia</p>
      </div>
      {guardia.length === 0 ? (
        <p className="px-3 py-3 text-sm text-gray-500">Sin oficial de permanencia ni clase de día asignados este día.</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {guardia.map(({ codigo, persona: f }) => {
            const e = ETIQUETA_GUARDIA[codigo];
            const tel = telefonoLlamable(f.celular);
            return (
              <li key={`${codigo}-${f.n}`} className="px-3 py-2.5 flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold text-emerald-700 uppercase tracking-wide">
                    {e.titulo}{e.detalle ? ` · ${e.detalle}` : ''}
                  </p>
                  <p className="text-sm font-bold text-gray-900 leading-snug">{f.grado} {f.apellidos}</p>
                  <p className="text-xs text-gray-500">
                    {f.area}{f.entrada ? ` · ${f.entrada}${f.salida ? `–${f.salida}` : ''}` : ''}
                  </p>
                </div>
                {tel && (
                  <a href={`tel:${tel}`} aria-label={`Llamar a ${f.apellidos}`}
                    className="flex-shrink-0 h-10 px-3 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-bold flex items-center gap-1.5">
                    <Phone className="w-4 h-4" /> <span className="hidden sm:inline">{f.celular}</span><span className="sm:hidden">Llamar</span>
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

// ------------------------------------------------------------
// AUSENTES DEL DIA: vacaciones y descanso medico
// ------------------------------------------------------------
export const SeccionAusentes = ({ filas = [] }) => {
  const aus = ausentesDelDia(filas, f => f.turno);
  if (!aus.VAC.length && !aus.DM.length) return null;
  return (
    <section className="bg-white rounded-xl border border-gray-200 mb-4 overflow-hidden" aria-label="Ausentes del dia">
      <div className="px-3 py-2 border-b border-gray-100 bg-gray-50">
        <p className="text-[11px] font-bold text-gray-600 uppercase tracking-wide">Ausentes del día</p>
      </div>
      <div className="grid sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-gray-100">
        {TIPOS_AUSENCIA.map(t => (
          <div key={t.k} className="px-3 py-2.5">
            <p className="text-[12px] font-bold text-gray-700 flex items-center gap-1.5 mb-1">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: t.color }} />{t.label}
              <span className="text-gray-400 font-semibold">({aus[t.k].length})</span>
            </p>
            {aus[t.k].length ? (
              <ul className="space-y-0.5">
                {aus[t.k].map(f => (
                  <li key={f.n} className="text-[12px] text-gray-800 leading-snug">
                    {f.grado} {f.apellidos} <span className="text-gray-400">· {f.area}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-[12px] text-gray-400">Nadie</p>}
          </div>
        ))}
      </div>
    </section>
  );
};

const DocumentoRol = ({ data }) => {
  const resumen = data.resumen;
  const [q, setQ] = useState('');
  const filasCel = useMemo(() => {
    const t = q.trim().toUpperCase();
    if (!t) return data.filas || [];
    return (data.filas || []).filter(f => [f.apellidos, f.grado, f.area, f.turno].some(v => String(v || '').toUpperCase().includes(t)));
  }, [data.filas, q]);

  return (
    <>
      {/* Cabecera */}
      <div className="mb-4 text-center bg-white rounded-xl border border-gray-200 p-4">
        <div className="flex items-center justify-center gap-3 mb-1">
          <img src="/images/escudo-sanidad.png" alt="HRPA" className="w-12 h-12 object-contain" onError={(e) => { e.target.style.display = 'none'; }} />
        </div>
        <h1 className="text-lg sm:text-xl font-bold text-gray-900 uppercase">ROL DE SERVICIO</h1>
        <p className="text-sm font-semibold text-gray-700 mt-1">{data.titulo}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 mt-3 text-left">
          {(data.contactos || []).map((c, i) => {
            const tel = telefonoLlamable(c.valor);
            return (
              <div key={i} className="bg-gray-50 rounded-lg px-3 py-2">
                <p className="text-[10px] font-semibold text-gray-500 uppercase">{c.label}</p>
                {tel
                  ? <a href={`tel:${tel}`} className="text-sm sm:text-xs text-emerald-700 font-semibold break-words">{c.valor}</a>
                  : <p className="text-sm sm:text-xs text-gray-800 break-words">{c.valor}</p>}
              </div>
            );
          })}
        </div>
      </div>

      <TarjetaGuardia filas={data.filas} />
      <SeccionAusentes filas={data.filas} />

      {/* Resumen PERSONAL — celular: tres cifras; PC: tabla completa */}
      <div className="sm:hidden grid grid-cols-3 gap-2 mb-4">
        {[['Efectivos', resumen.efectivos.total], ['Descuentos', resumen.descuentos.total], ['Disponibles', resumen.disponibles.total]].map(([k, v]) => (
          <div key={k} className="bg-white rounded-xl border border-gray-200 py-2.5 text-center">
            <p className="text-xl font-bold text-gray-900 tabular-nums">{v}</p>
            <p className="text-[11px] font-semibold text-gray-500">{k}</p>
          </div>
        ))}
      </div>
      <div className="hidden sm:block bg-white rounded-xl border border-gray-200 overflow-hidden mb-4">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-gray-100 text-gray-700">
                <th rowSpan="2" className="px-2 py-2 font-semibold">PERSONAL</th>
                <th colSpan="2" className="px-2 py-2 font-semibold">OFICIALES PNP</th>
                <th colSpan="2" className="px-2 py-2 font-semibold">SUBOFICIALES PNP</th>
                <th rowSpan="2" className="px-2 py-2 font-semibold">CIVIL</th>
                <th rowSpan="2" className="px-2 py-2 font-semibold">TOTAL</th>
              </tr>
              <tr className="bg-gray-100 text-gray-500">
                <th className="px-2 py-1 font-medium">ARMAS</th>
                <th className="px-2 py-1 font-medium">SERVICIOS</th>
                <th className="px-2 py-1 font-medium">ARMAS</th>
                <th className="px-2 py-1 font-medium">SERVICIOS</th>
              </tr>
            </thead>
            <tbody>
              {[['EFECTIVOS', resumen.efectivos], ['DESCUENTOS', resumen.descuentos], ['DISPONIBLES', resumen.disponibles]].map(([k, r]) => (
                <tr key={k} className="border-t border-gray-200">
                  <td className="px-2 py-2 font-semibold text-gray-800">{k}</td>
                  {r.por_grupo.map((v, i) => <td key={i} className="px-2 py-2 text-center text-gray-700">{v}</td>)}
                  <td className="px-2 py-2 text-center font-bold text-gray-900 bg-gray-50">{r.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Vehiculos */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden mb-4">
        <div className="border-b border-gray-200 px-3 py-2 bg-gray-50">
          <p className="text-[10px] font-semibold text-gray-600 uppercase">Vehiculos</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-gray-100 text-gray-700">
                <th className="px-2 py-2 font-semibold text-center" style={{ width: '8%' }}>N°</th>
                <th className="px-2 py-2 font-semibold text-left" style={{ width: '52%' }}>TIPO</th>
                <th className="px-2 py-2 font-semibold text-left" style={{ width: '40%' }}>PLACA</th>
              </tr>
            </thead>
            <tbody>
              {(data.vehiculos?.lista || []).map((v) => (
                <tr key={v.n} className="border-t border-gray-200">
                  <td className="px-2 py-2 text-center text-gray-500">{v.n}</td>
                  <td className="px-2 py-2 text-gray-700">{v.tipo}</td>
                  <td className="px-2 py-2 text-gray-700">{v.placa}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {(data.vehiculos?.matriz || []).length > 0 && (
          <div className="border-t border-gray-200 px-3 py-3">
            <p className="text-[10px] font-semibold text-gray-500 uppercase mb-2">Disponibilidad de vehiculos</p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-gray-100 text-gray-700">
                    <th className="px-3 py-1.5 font-semibold text-left" style={{ width: '55%' }}>CONDICION</th>
                    <th className="px-3 py-1.5 font-semibold text-center" style={{ width: '15%' }}>AMB.</th>
                    <th className="px-3 py-1.5 font-semibold text-center" style={{ width: '15%' }}>V.COM.</th>
                    <th className="px-3 py-1.5 font-semibold text-center" style={{ width: '15%' }}>TOTAL</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.vehiculos.matriz || []).map((m, i) => (
                    <tr key={i} className="border-t border-gray-100">
                      <td className="px-3 py-1.5 font-medium text-gray-700">{m.etiqueta}</td>
                      <td className="px-3 py-1.5 text-center text-gray-700">{m.ambulancia}</td>
                      <td className="px-3 py-1.5 text-center text-gray-700">{m.vcomando}</td>
                      <td className="px-3 py-1.5 text-center font-semibold text-gray-800">{m.total}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Personal — celular: lista con buscador */}
      <div className="sm:hidden bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="px-3 py-2.5 border-b border-gray-100 bg-gray-50">
          <div className="flex items-center justify-between mb-2">
            <p className="text-[11px] font-bold text-gray-600 uppercase tracking-wide">Personal del día</p>
            <span className="text-[11px] text-gray-400">{filasCel.length} de {(data.filas || []).length}</span>
          </div>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar nombre, área o turno"
              className="w-full h-11 pl-9 pr-3 rounded-lg border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/25" />
          </div>
        </div>
        <ul className="divide-y divide-gray-100">
          {filasCel.map((f) => {
            const tel = telefonoLlamable(f.celular);
            return (
              <li key={f.n} className="px-3 py-2.5 flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-gray-900 leading-snug">{f.apellidos}</p>
                  <p className="text-xs text-gray-500 truncate">{f.grado} · {f.area}</p>
                  <p className="text-xs text-gray-700 mt-0.5">
                    <span className="font-semibold">{f.turno || '—'}</span>
                    {f.entrada ? <span className="text-gray-400"> · {f.entrada}{f.salida ? `–${f.salida}` : ''}</span> : null}
                  </p>
                </div>
                {tel && (
                  <a href={`tel:${tel}`} aria-label={`Llamar a ${f.apellidos}`}
                    className="flex-shrink-0 w-10 h-10 rounded-lg border border-gray-200 text-gray-500 grid place-items-center">
                    <Phone className="w-4 h-4" />
                  </a>
                )}
              </li>
            );
          })}
          {!filasCel.length && <li className="px-3 py-6 text-center text-sm text-gray-400">Sin coincidencias</li>}
        </ul>
      </div>

      {/* Personal — PC: tabla completa (table-fixed, sin scroll horizontal) */}
      <div className="hidden sm:block bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="rol-table w-full text-xs table-fixed">
            <thead>
              <tr className="bg-gray-100 text-gray-700">
                {(data.columnas || []).map((c, i) => (
                  <th
                    key={i}
                    style={{ width: `${ANCHOS_COLUMNAS[i] || 10}%` }}
                    className="px-2 py-2 font-semibold text-left border-b border-gray-200"
                    title={c}
                  >
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(data.filas || []).map((f) => (
                <tr key={f.n} className="border-b border-gray-100 hover:bg-gray-50">
                  <td className="px-2 py-1.5 text-gray-500 truncate">{f.n}</td>
                  <td className="px-2 py-1.5 text-gray-500 truncate" title={f.codigo}>{f.codigo}</td>
                  <td className="px-2 py-1.5 text-gray-800 truncate" title={f.grado}>{f.grado}</td>
                  <td className="px-2 py-1.5 text-gray-800 font-medium truncate" title={f.apellidos}>{f.apellidos}</td>
                  <td className="px-2 py-1.5 text-gray-600 truncate" title={f.area}>{f.area}</td>
                  <td className="px-2 py-1.5 text-gray-600 truncate" title={f.turno}>{f.turno}</td>
                  <td className="px-2 py-1.5 text-gray-500 truncate">{f.entrada}</td>
                  <td className="px-2 py-1.5 text-gray-500 truncate">{f.salida}</td>
                  <td className="px-2 py-1.5 text-gray-600 truncate" title={f.celular}>{f.celular}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
};

export default DocumentoRol;
