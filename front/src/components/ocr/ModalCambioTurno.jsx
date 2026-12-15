// src/components/ocr/ModalCambioTurno.jsx
// Cambio de turno con historial (admin). Flujo tactil:
// 1) tocar el dia en el calendario, 2) tocar el turno nuevo, 3) "Agregar".
// Al aplicar: registra en CELDA_MODIFICADA y luego guarda cada celda.
// Es el cambio que el administrador hace con OFICIO: el N° de oficio es
// obligatorio y queda en el registro CAMBIOS (reporte anual por persona).

import React, { useState, useMemo, useEffect } from 'react';
import { GitCompare, Loader2, CheckCircle2, X, Plus, ArrowRight, Search } from 'lucide-react';
import { TURNOS, TURNO_MAP, MESES } from './constantes';
import { SEMANA, celdasMes } from './movil/calendario';
import ModalBase, { claseInput, claseLabel, claseBotonPrimario, claseBotonSecundario, COLOR_MODAL, Aviso } from '../ui/ModalBase';

const tam = (c = '') => (c.length >= 4 ? 'text-[9px]' : c.length === 3 ? 'text-[10px]' : 'text-[12px]');

const ModalCambioTurno = ({
  isOpen,
  onClose,
  trabajador,
  turnos,
  mes,
  anio,
  onRegistrarCambio,
  onGuardarCelda,
}) => {
  const [diaSeleccionado, setDiaSeleccionado] = useState(null);
  const [turnoNuevo, setTurnoNuevo] = useState('');
  const [motivo, setMotivo] = useState('');
  const [documento, setDocumento] = useState('');
  const [cambiosPendientes, setCambiosPendientes] = useState([]);
  const [guardando, setGuardando] = useState(false);
  const [guardadoExitoso, setGuardadoExitoso] = useState(false);
  const [error, setError] = useState('');
  const [qTurno, setQTurno] = useState('');

  // Cada vez que se abre para otra persona se empieza limpio.
  useEffect(() => {
    if (isOpen) {
      setDiaSeleccionado(null); setTurnoNuevo(''); setMotivo(''); setDocumento('');
      setCambiosPendientes([]); setGuardadoExitoso(false); setError(''); setQTurno('');
    }
  }, [isOpen, trabajador?.id]);

  const celdas = useMemo(() => celdasMes(anio, mes), [anio, mes]);
  const turnosFiltrados = useMemo(() => {
    const t = qTurno.trim().toUpperCase();
    return t ? TURNOS.filter(x => x.codigo.toUpperCase().includes(t) || x.nombre.toUpperCase().includes(t)) : TURNOS;
  }, [qTurno]);

  if (!isOpen || !trabajador) return null;

  const turnosEmp = turnos[trabajador.id] || {};

  const agregarCambio = () => {
    if (!diaSeleccionado || !turnoNuevo) return;
    const actual = turnosEmp[diaSeleccionado] || '';
    setCambiosPendientes(prev => [
      ...prev.filter(c => c.dia !== diaSeleccionado),
      {
        dia: diaSeleccionado,
        turnoAnterior: actual ? TURNO_MAP[actual]?.nombre || actual : 'SIN ASIGNAR',
        turnoNuevo: TURNO_MAP[turnoNuevo]?.nombre || turnoNuevo,
        turnoNuevoCodigo: turnoNuevo,
        motivo: motivo.trim() || 'Cambio de turno',
      },
    ].sort((a, b) => a.dia - b.dia));
    setDiaSeleccionado(null);
    setTurnoNuevo('');
    setMotivo('');
  };

  const aplicarCambios = async () => {
    if (!cambiosPendientes.length) return;
    if (documento.trim().length < 2) { setError('Ingrese el N° de oficio o documento que sustenta el cambio.'); return; }
    setGuardando(true); setGuardadoExitoso(false); setError('');
    try {
      await onRegistrarCambio(trabajador.id, cambiosPendientes);
      const fallidos = [];
      if (onGuardarCelda && trabajador.fila) {
        for (const c of cambiosPendientes) {
          try { await onGuardarCelda(trabajador.fila, c.dia, c.turnoNuevoCodigo, { documento: documento.trim(), motivo: c.motivo, dni: trabajador.dni || '' }); }
          catch (e) { console.error(`Error guardando dia ${c.dia}:`, e); fallidos.push(c.dia); }
        }
      }
      if (fallidos.length) {
        setError(`No se guardaron los días ${fallidos.join(', ')}. Revise la conexión e intente otra vez.`);
        setCambiosPendientes(prev => prev.filter(c => fallidos.includes(c.dia)));
        return;
      }
      setGuardadoExitoso(true);
      setTimeout(() => { setCambiosPendientes([]); setGuardadoExitoso(false); onClose(); }, 1200);
    } catch (e) {
      setError(e?.message || 'No se pudieron aplicar los cambios');
    } finally {
      setGuardando(false);
    }
  };

  const tSel = TURNO_MAP[turnoNuevo];
  const actualSel = diaSeleccionado ? turnosEmp[diaSeleccionado] || '' : '';

  return (
    <ModalBase
      onClose={onClose}
      bloqueado={guardando}
      titulo="Cambio de turno"
      subtitulo={`${trabajador.grado || ''} ${trabajador.nombre}`.trim()}
      icono={GitCompare}
      ancho="sm:max-w-2xl"
      z="z-[300]"
      pie={(
        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={guardando} className={`${claseBotonSecundario} flex-1 sm:flex-none`}>Cancelar</button>
          <button type="button" onClick={aplicarCambios} disabled={!cambiosPendientes.length || guardando}
            className={`${claseBotonPrimario} flex-[2] sm:flex-none sm:ml-auto ${guardadoExitoso ? '!bg-emerald-500' : ''}`}
            style={guardadoExitoso ? undefined : { backgroundColor: COLOR_MODAL }}>
            {guardando ? <><Loader2 className="w-4 h-4 animate-spin" /> Guardando…</>
              : guardadoExitoso ? <><CheckCircle2 className="w-4 h-4" /> Guardado</>
                : <>Aplicar {cambiosPendientes.length || ''} cambio{cambiosPendientes.length === 1 ? '' : 's'}</>}
          </button>
        </div>
      )}
    >
      <div className="space-y-5">
        {/* Sustento: N° de oficio (obligatorio, queda en el registro anual) */}
        <section>
          <label htmlFor="ct-documento" className={claseLabel}>N° de oficio o documento *</label>
          <input id="ct-documento" value={documento} onChange={e => { setDocumento(e.target.value); setError(''); }}
            maxLength={80} placeholder="Ej: Oficio N° 123-2027-HRA" className={claseInput} />
          <p className="mt-1 text-[12px] text-slate-500">Queda registrado en el historial de cambios de esta persona.</p>
        </section>

        {/* 1. Dia */}
        <section>
          <p className={claseLabel}>1 · Toque el día — {MESES[mes - 1]} {anio}</p>
          <div className="grid grid-cols-7 gap-1 mb-1">
            {SEMANA.map(s => <span key={s.dow} className={`text-center text-[10px] font-bold uppercase ${s.dow === 0 || s.dow === 6 ? 'text-rose-400' : 'text-slate-400'}`}>{s.corto}</span>)}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {celdas.map((c, i) => {
              if (!c) return <span key={`v${i}`} />;
              const pendiente = cambiosPendientes.find(x => x.dia === c.dia);
              const cod = pendiente ? pendiente.turnoNuevoCodigo : (turnosEmp[c.dia] || '');
              const t = TURNO_MAP[cod];
              const sel = diaSeleccionado === c.dia;
              return (
                <button key={c.dia} type="button" onClick={() => setDiaSeleccionado(sel ? null : c.dia)} aria-pressed={sel}
                  aria-label={`Dia ${c.dia}: ${t?.nombre || 'sin turno'}`}
                  className={`relative h-12 rounded-xl flex flex-col items-center justify-center transition active:scale-95
                    ${sel ? 'ring-2 ring-slate-900 ring-offset-1' : pendiente ? 'ring-2 ring-orange-400' : ''}`}
                  style={{ backgroundColor: t ? t.color : (c.esFinDeSemana ? '#fff5f5' : '#f8fafc') }}>
                  <span className="text-[10px] font-semibold leading-none" style={{ color: t ? t.texto : '#94a3b8', opacity: 0.75 }}>{c.dia}</span>
                  <span className={`font-extrabold leading-tight ${cod ? tam(cod) : 'text-[11px]'}`} style={{ color: t ? t.texto : '#cbd5e1' }}>{cod || '·'}</span>
                  {pendiente && <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-orange-500 ring-2 ring-white" />}
                </button>
              );
            })}
          </div>
        </section>

        {/* 2. Turno nuevo */}
        <section className={diaSeleccionado ? '' : 'opacity-50 pointer-events-none'} aria-disabled={!diaSeleccionado}>
          <div className="flex items-end justify-between gap-2 mb-1.5">
            <p className={`${claseLabel} !mb-0`}>2 · Turno nuevo {diaSeleccionado ? `para el día ${diaSeleccionado}` : ''}</p>
            {diaSeleccionado && <span className="text-[12px] text-slate-500">Actual: <strong>{actualSel || 'vacío'}</strong></span>}
          </div>
          <div className="relative mb-2">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input type="search" value={qTurno} onChange={e => setQTurno(e.target.value)} placeholder="Buscar turno" className={`${claseInput} pl-10`} />
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
            {turnosFiltrados.map(t => {
              const activo = turnoNuevo === t.codigo;
              return (
                <button key={t.codigo} type="button" onClick={() => setTurnoNuevo(t.codigo)} aria-pressed={activo} title={t.nombre}
                  className={`flex-shrink-0 min-w-[44px] h-11 px-2 rounded-xl font-extrabold transition active:scale-90 ${tam(t.codigo)} ${activo ? 'ring-2 ring-slate-900 ring-offset-1' : ''}`}
                  style={{ backgroundColor: t.color, color: t.texto }}>
                  {t.codigo}
                </button>
              );
            })}
          </div>
          {tSel && <p className="text-[13px] text-slate-600 mt-1.5">Seleccionado: <strong>{tSel.nombre}</strong>{tSel.horas ? ` · ${tSel.horas} h` : ''}</p>}
        </section>

        {/* 3. Motivo + agregar */}
        <section className={diaSeleccionado ? '' : 'opacity-50 pointer-events-none'}>
          <label htmlFor="ct-motivo" className={claseLabel}>3 · Motivo (opcional)</label>
          <div className="flex gap-2">
            <input id="ct-motivo" value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Ej: permuta, comisión" className={`${claseInput} flex-1`} />
            <button type="button" onClick={agregarCambio} disabled={!diaSeleccionado || !turnoNuevo}
              className={`${claseBotonPrimario} flex-shrink-0 px-4`} style={{ backgroundColor: COLOR_MODAL }}>
              <Plus className="w-4 h-4" /> Agregar
            </button>
          </div>
        </section>

        {cambiosPendientes.length > 0 && (
          <section>
            <p className={claseLabel}>Cambios por aplicar ({cambiosPendientes.length})</p>
            <ul className="space-y-2">
              {cambiosPendientes.map((c) => {
                const t = TURNO_MAP[c.turnoNuevoCodigo];
                return (
                  <li key={c.dia} className="flex items-center gap-2.5 p-2.5 bg-orange-50 rounded-xl border border-orange-200">
                    <span className="w-12 text-center text-[12px] font-extrabold text-slate-700 flex-shrink-0">Día {c.dia}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] flex items-center gap-1.5 flex-wrap">
                        <span className="line-through text-slate-400">{c.turnoAnterior}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                        <span className="font-bold px-1.5 rounded" style={t ? { backgroundColor: t.color, color: t.texto } : undefined}>{c.turnoNuevo}</span>
                      </p>
                      <p className="text-[12px] text-slate-500 truncate">{c.motivo}</p>
                    </div>
                    <button type="button" onClick={() => setCambiosPendientes(prev => prev.filter(x => x.dia !== c.dia))} aria-label={`Quitar cambio del dia ${c.dia}`}
                      className="w-10 h-10 grid place-items-center rounded-lg text-red-500 hover:bg-red-50 flex-shrink-0">
                      <X className="w-4 h-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {error && <Aviso>{error}</Aviso>}
      </div>
    </ModalBase>
  );
};

export default ModalCambioTurno;
