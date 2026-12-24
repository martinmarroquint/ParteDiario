// src/components/ocr/ModalExoneracion.jsx
// ============================================================
// EXONERACION DE ESFUERZO FISICO (jefes y admin)
// Registra el periodo (inicio + dias -> termino) y lista las del anio del
// personal visible, con opcion de anular. No modifica el rol.
// ============================================================

import React, { useEffect, useMemo, useState } from 'react';
import { ShieldAlert, Search, Loader2, AlertTriangle, X, Check, Trash2, Stethoscope } from 'lucide-react';
import ModalBase, { claseLabel, claseInput, claseBotonPrimario, claseBotonSecundario, COLOR_MODAL } from '../ui/ModalBase';
import { ahoraLima } from '../../utils/fechaLima';
import { apiClient } from './services/apiClient';
import SelectorCIE10 from '../hojaReferencia/SelectorCIE10';
import {
  DIAS_EXONERACION_DEFECTO, COLOR_EXONERACION, fechaISO, sumarDias, fechaCorta,
  esDePersona, useExoneraciones, notificarCambioExoneraciones,
} from './services/exoneraciones';

const hoyISO = () => { const h = ahoraLima(); return fechaISO(h.getFullYear(), h.getMonth() + 1, h.getDate()); };
const diasEntre = (a, b) => {
  const [y1, m1, d1] = a.split('-').map(Number); const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000) + 1;
};

const nombreMedico = (m) => m?.medico_nombre || m?.nombre || '';
// "J45.9 - Asma | M54.5 - Lumbago" -> "J45.9, M54.5" (en la lista basta el codigo).
const codigosCie = (txt) => String(txt || '').split('|').map(t => t.split(' - ')[0].trim()).filter(Boolean).join(', ');

const ModalExoneracion = ({ isOpen, onClose, personal = [], medicos = [], anio, onSuccess, personaInicial = null }) => {
  const [busqueda, setBusqueda] = useState('');
  const [persona, setPersona] = useState(null);
  const [busquedaMedico, setBusquedaMedico] = useState('');
  const [medico, setMedico] = useState(null);
  const [desde, setDesde] = useState(hoyISO);
  const [dias, setDias] = useState(DIAS_EXONERACION_DEFECTO);
  const [documento, setDocumento] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [diagnosticos, setDiagnosticos] = useState([]); // CIE-10 [{codigo, descripcion}]
  const [guardando, setGuardando] = useState(false);
  const [anulando, setAnulando] = useState(null);
  const [error, setError] = useState(null);
  const anioLista = anio || ahoraLima().getFullYear();
  const { exoneraciones, recargar } = useExoneraciones(isOpen ? anioLista : null);

  useEffect(() => {
    if (!isOpen) return;
    setBusqueda(''); setPersona(personaInicial); setDesde(hoyISO()); setDias(DIAS_EXONERACION_DEFECTO);
    setDocumento(''); setObservaciones(''); setError(null);
    setMedico(null); setBusquedaMedico(''); setDiagnosticos([]);
  }, [isOpen, personaInicial]);

  const diasNum = Math.max(1, Math.min(366, Number(dias) || 1));
  const hasta = sumarDias(desde, diasNum - 1);

  const sugerencias = useMemo(() => {
    const t = busqueda.trim().toUpperCase();
    if (!t) return [];
    return personal.filter(p =>
      String(p.nombre || '').toUpperCase().includes(t) || String(p.dni || '').includes(t)
    ).slice(0, 8);
  }, [personal, busqueda]);

  const sugerenciasMedico = useMemo(() => {
    const t = busquedaMedico.trim().toUpperCase();
    if (!t) return [];
    return medicos.filter(m => nombreMedico(m).toUpperCase().includes(t)).slice(0, 8);
  }, [medicos, busquedaMedico]);

  // Solo las del personal que esta cuenta ve en esta vista.
  const lista = useMemo(() => exoneraciones
    .filter(e => personal.some(p => esDePersona(e, p)))
    .filter(e => !persona || esDePersona(e, persona))
    .sort((a, b) => (b.desde > a.desde ? 1 : -1)),
  [exoneraciones, personal, persona]);

  const solapada = persona && lista.find(e => esDePersona(e, persona) && e.desde <= hasta && e.hasta >= desde);

  const guardar = async () => {
    if (!persona) { setError('Seleccione al personal'); return; }
    if (!medico) { setError('Seleccione el médico que otorga la exoneración'); return; }
    if (!diagnosticos.length) { setError('Indique al menos un diagnóstico CIE-10'); return; }
    if (!desde) { setError('Indique la fecha de inicio'); return; }
    setGuardando(true); setError(null);
    try {
      await apiClient.crearExoneracion({
        dni: persona.dni || '', grado: persona.grado || '', nombre: persona.nombre,
        area: persona.area || '', desde, hasta,
        documento: documento.trim(), observaciones: observaciones.trim(),
        medico: nombreMedico(medico), medico_especialidad: medico.especialidad || '',
        cie10: diagnosticos.map(d => `${d.codigo} - ${d.descripcion}`).join(' | '),
      });
      notificarCambioExoneraciones();
      recargar();
      onSuccess?.(`Exoneración registrada: ${persona.nombre} del ${fechaCorta(desde)} al ${fechaCorta(hasta)}`, 'success');
      setPersona(null); setBusqueda(''); setDocumento(''); setObservaciones('');
      setMedico(null); setBusquedaMedico(''); setDiagnosticos([]);
    } catch (e) {
      setError(e?.message || 'No se pudo registrar la exoneración');
    } finally {
      setGuardando(false);
    }
  };

  const anular = async (e) => {
    if (!window.confirm(`¿Anular la exoneración de ${e.nombre} (${fechaCorta(e.desde)} al ${fechaCorta(e.hasta)})?`)) return;
    setAnulando(e.id); setError(null);
    try {
      await apiClient.anularExoneracion(e.id);
      notificarCambioExoneraciones();
      recargar();
      onSuccess?.('Exoneración anulada', 'success');
    } catch (err) {
      setError(err?.message || 'No se pudo anular');
    } finally {
      setAnulando(null);
    }
  };

  if (!isOpen) return null;

  return (
    <ModalBase
      onClose={onClose}
      titulo="Exoneración de esfuerzo físico"
      subtitulo="Indicador con inicio y término · no modifica el rol"
      icono={ShieldAlert}
      ancho="sm:max-w-2xl"
      z="z-[520]"
      bloqueado={guardando}
      pantallaCompleta
      pie={(
        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={guardando} className={`${claseBotonSecundario} flex-1 sm:flex-none sm:ml-auto`}>Cerrar</button>
          <button type="button" onClick={guardar} disabled={guardando || !persona || !medico || !diagnosticos.length}
            className={`${claseBotonPrimario} flex-[2] sm:flex-none`} style={{ backgroundColor: COLOR_MODAL }}>
            {guardando ? <><Loader2 className="w-4 h-4 animate-spin" /> Guardando...</> : <><Check className="w-4 h-4" /> Registrar</>}
          </button>
        </div>
      )}
    >
      <div className="space-y-4">
        {/* Personal */}
        <div>
          <label className={claseLabel} htmlFor="exo-buscar">Personal</label>
          {persona ? (
            <div className="flex items-center gap-2 p-3 rounded-xl border border-emerald-200 bg-emerald-50">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-slate-800 truncate">{persona.nombre}</p>
                <p className="text-xs text-slate-500 truncate">{[persona.grado, persona.dni, persona.area].filter(Boolean).join(' · ')}</p>
              </div>
              <button type="button" onClick={() => setPersona(null)} aria-label="Cambiar personal"
                className="w-9 h-9 grid place-items-center rounded-lg text-slate-500 hover:bg-white"><X className="w-4 h-4" /></button>
            </div>
          ) : (
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              <input id="exo-buscar" value={busqueda} onChange={e => setBusqueda(e.target.value)}
                placeholder="Buscar por nombre o DNI…" autoComplete="off" className={`${claseInput} pl-10`} />
              {sugerencias.length > 0 && (
                <div className="absolute z-10 mt-1 w-full bg-white rounded-xl border border-slate-200 shadow-lg overflow-hidden">
                  {sugerencias.map(p => (
                    <button key={p.id} type="button" onClick={() => { setPersona(p); setBusqueda(''); }}
                      className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 border-b border-slate-100 last:border-0">
                      <span className="block text-sm font-semibold text-slate-800 truncate">{p.nombre}</span>
                      <span className="block text-xs text-slate-500 truncate">{[p.grado, p.area].filter(Boolean).join(' · ')}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Medico que otorga la exoneracion */}
        <div>
          <label className={claseLabel} htmlFor="exo-medico">Médico que la otorga</label>
          {medico ? (
            <div className="flex items-center gap-2 p-3 rounded-xl border border-sky-200 bg-sky-50">
              <Stethoscope className="w-4 h-4 text-sky-600 flex-shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-slate-800 truncate">{nombreMedico(medico)}</p>
                <p className="text-xs text-slate-500 truncate">{[medico.grado, medico.especialidad].filter(Boolean).join(' · ')}</p>
              </div>
              <button type="button" onClick={() => setMedico(null)} aria-label="Cambiar médico"
                className="w-9 h-9 grid place-items-center rounded-lg text-slate-500 hover:bg-white"><X className="w-4 h-4" /></button>
            </div>
          ) : (
            <div className="relative">
              <Stethoscope className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              <input id="exo-medico" value={busquedaMedico} onChange={e => setBusquedaMedico(e.target.value)}
                placeholder={medicos.length ? 'Buscar médico…' : 'No hay médicos cargados en el sistema'} autoComplete="off"
                className={`${claseInput} pl-10`} />
              {sugerenciasMedico.length > 0 && (
                <div className="absolute z-10 mt-1 w-full bg-white rounded-xl border border-slate-200 shadow-lg overflow-hidden">
                  {sugerenciasMedico.map(m => (
                    <button key={m.id || m.medico_dni} type="button" onClick={() => { setMedico(m); setBusquedaMedico(''); }}
                      className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 border-b border-slate-100 last:border-0">
                      <span className="block text-sm font-semibold text-slate-800 truncate">{nombreMedico(m)}</span>
                      <span className="block text-xs text-slate-500 truncate">{[m.grado, m.especialidad].filter(Boolean).join(' · ')}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Diagnostico CIE-10 (obligatorio) */}
        <div>
          <p className={claseLabel}>Diagnóstico CIE-10 <span className="normal-case font-semibold text-slate-400 tracking-normal">· obligatorio</span></p>
          <SelectorCIE10 onSelect={setDiagnosticos} seleccionados={diagnosticos} maxSelecciones={10} />
        </div>

        {/* Periodo */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div>
            <label className={claseLabel} htmlFor="exo-desde">Inicio</label>
            <input id="exo-desde" type="date" value={desde} onChange={e => e.target.value && setDesde(e.target.value)} className={claseInput} />
          </div>
          <div>
            <label className={claseLabel} htmlFor="exo-dias">Días</label>
            <input id="exo-dias" type="number" min={1} max={366} value={dias} onChange={e => setDias(e.target.value)} className={claseInput} />
          </div>
          <div className="col-span-2 sm:col-span-1">
            <label className={claseLabel} htmlFor="exo-hasta">Término (incluido)</label>
            <input id="exo-hasta" type="date" value={hasta} min={desde}
              onChange={e => e.target.value && e.target.value >= desde && setDias(diasEntre(desde, e.target.value))}
              className={claseInput} />
          </div>
        </div>
        <p className="text-xs text-slate-500 -mt-2">
          {diasNum} día{diasNum !== 1 ? 's' : ''}: del <strong>{fechaCorta(desde)}</strong> al <strong>{fechaCorta(hasta)}</strong>. Por defecto son {DIAS_EXONERACION_DEFECTO} días.
        </p>

        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className={claseLabel} htmlFor="exo-doc">Documento (opcional)</label>
            <input id="exo-doc" value={documento} onChange={e => setDocumento(e.target.value)} maxLength={200}
              placeholder="N° de certificado / papeleta" className={claseInput} />
          </div>
          <div>
            <label className={claseLabel} htmlFor="exo-obs">Observaciones (opcional)</label>
            <input id="exo-obs" value={observaciones} onChange={e => setObservaciones(e.target.value)} maxLength={500}
              placeholder="Detalle" className={claseInput} />
          </div>
        </div>

        {solapada && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2 text-sm text-amber-800">
            <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <span>Ya tiene una exoneración que se cruza con estas fechas ({fechaCorta(solapada.desde)} al {fechaCorta(solapada.hasta)}).</span>
          </div>
        )}
        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2 text-sm font-semibold text-red-700" role="alert">
            <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" /><span>{error}</span>
          </div>
        )}

        {/* Registradas */}
        <div>
          <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">
            {persona ? `Exoneraciones de ${persona.nombre}` : 'Exoneraciones registradas'} · {anioLista}
          </h3>
          {lista.length === 0 ? (
            <p className="p-4 text-center text-sm text-slate-400 rounded-xl border border-dashed border-slate-200">Sin exoneraciones registradas.</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {lista.map(e => (
                <li key={e.id} className="flex items-center gap-3 px-3 py-2.5">
                  <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: COLOR_EXONERACION }} aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-800 truncate">{e.nombre}</p>
                    <p className="text-xs text-slate-500 truncate">
                      {fechaCorta(e.desde)} al {fechaCorta(e.hasta)} · {e.dias} días{e.cie10 ? ` · CIE-10: ${codigosCie(e.cie10)}` : ''}{e.medico ? ` · Dr(a). ${e.medico}` : ''}{e.documento ? ` · ${e.documento}` : ''}
                    </p>
                  </div>
                  {e.vigente && <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200 flex-shrink-0">Vigente</span>}
                  <button type="button" onClick={() => anular(e)} disabled={anulando === e.id} title="Anular"
                    aria-label={`Anular exoneración de ${e.nombre}`}
                    className="w-9 h-9 grid place-items-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-50 flex-shrink-0">
                    {anulando === e.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </ModalBase>
  );
};

export default ModalExoneracion;
