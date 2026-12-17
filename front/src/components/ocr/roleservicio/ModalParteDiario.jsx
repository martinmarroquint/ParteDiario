// src/components/ocr/roleservicio/ModalParteDiario.jsx
// MODAL del Parte Diario dentro del sistema (no navega a otra pestaña).
// Muestra el ROL DE SERVICIO del backend con selectores mes/dia.
//
// RENDIMIENTO: el PDF NO se renderiza al abrir el modal. Solo se genera
// cuando el usuario hace clic en DESCARGAR (usePDF bajo demanda) y el
// documento esta memoizado: cero renders en bucle, cero carga innecesaria.

import '../../../utils/polyfillPdf';
import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { X, Loader2, FileDown, AlertTriangle, FileWarning } from 'lucide-react';
import { usePDF } from '@react-pdf/renderer';
import apiClient from '../services/apiClient';
import RolServicioPDF from '@/pages/RolServicioPDF';
import DocumentoRol, { useMesesLibro, etiquetaMesLibro, formatearDia, hoyParteDiario, esParteDeHoy, puedeVerOtrosDias } from './DocumentoRol';

// Descarga un blob URL creando un <a> temporal
function descargarUrl(url, filename) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

const ModalParteDiario = ({ isOpen, onClose }) => {
  const [mes, setMes] = useState('');
  const mesesLibro = useMesesLibro();
  const [dia, setDia] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // PDF bajo demanda.
  // NOTA IMPORTANTE: usePDF({document: X}) solo usa X del PRIMER render en
  // react-pdf 4.x (el setup corre una sola vez con deps []). Si se pasa el
  // documento como prop, cambiar docActivo de null a un documento NO genera
  // nada: el boton quedaba muerto. Uso el patrón correcto: hook sin documento
  // y `usarPdf(doc)` explícito al hacer clic.
  const [pdf, usarPdf] = usePDF();
  const [descargarPendiente, setDescargarPendiente] = useState(false); // espera a que termine
  // Firma mes-dia del PDF actualmente generado (o en generacion). Evita
  // descargar el PDF equivocado si la data cambia a mitad de la generacion.
  const firmaPdfRef = useRef(null);
  const firma = data ? `${data.mes}-${data.dia}` : null;

  // El documento es ESTABLE entre renders: solo cambia cuando cambia data.
  const doc = useMemo(() => (data ? <RolServicioPDF data={data} /> : null), [data]);

  const cargar = useCallback(async (mesSel, diaSel) => {
    setLoading(true);
    setError('');
    try {
      const params = {};
      if (mesSel) params.mes = mesSel;
      if (diaSel) params.dia = diaSel;
      // _skipAuthRedirect: el endpoint es publico
      const res = await apiClient.get('/rol-servicio', params, {
        _skipAuthRedirect: true,
        _timeout: 90000,
        _retries: 1,
        _retryDelays: [3000],
      });
      setData(res);
      setMes(res.mes);
      setDia(String(res.dia));
      return true;
    } catch (e) {
      setError(e.message || 'No se pudo cargar el rol de servicio.');
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  // Siempre se pide HOY explicitamente (hora de Lima). Si la pestana del mes
  // aun no existe, se cae al dia por defecto del backend.
  const cargarHoy = useCallback(async () => {
    const h = hoyParteDiario();
    const ok = await cargar(h.mes, h.dia);
    if (!ok) await cargar('', '');
  }, [cargar]);

  // Si se estaba viendo HOY y cambia la fecha (pasada la medianoche, o al
  // volver a la pestana otro dia), se pasa solo al nuevo dia.
  const seguirHoyRef = useRef(true);
  useEffect(() => { if (data) seguirHoyRef.current = esParteDeHoy(data); }, [data]);
  useEffect(() => {
    if (!isOpen) return undefined;
    const revisar = () => {
      if (document.visibilityState !== 'visible' || !seguirHoyRef.current) return;
      if (data && !esParteDeHoy(data)) cargarHoy();
    };
    const id = setInterval(revisar, 60000);
    document.addEventListener('visibilitychange', revisar);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', revisar); };
  }, [isOpen, data, cargarHoy]);

  // Carga al abrir el modal
  useEffect(() => {
    if (isOpen) cargarHoy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Bloquea el scroll del fondo mientras el modal esta abierto
  useEffect(() => {
    document.body.style.overflow = isOpen ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [isOpen]);

  // Cerrar con Escape
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const nombreArchivo = data
    ? `ROL_SERVICIO_${(data.titulo || 'PARTE_DIARIO').replace(/[^A-Za-z0-9]+/g, '_')}.pdf`
    : 'ROL_SERVICIO.pdf';

  // Cuando la instancia del PDF termina y hay una descarga pendiente → descarga.
  useEffect(() => {
    if (descargarPendiente && pdf.url && !pdf.loading && firmaPdfRef.current === firma) {
      descargarUrl(pdf.url, nombreArchivo);
      setDescargarPendiente(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [descargarPendiente, pdf.url, pdf.loading, firma]);

  if (!isOpen) return null;

  // Solo el administrador elige otro dia; el resto ve solo el parte de hoy.
  const esAdmin = puedeVerOtrosDias();

  const cambiarMes = (m) => {
    const primerDia = data && m === data.mes ? data.dia : 1;
    setMes(m);
    setDia(String(primerDia));
    cargar(m, primerDia);
  };

  const cambiarDia = (d) => {
    setDia(d);
    cargar(mes, Number(d));
  };

  // Solo se genera el PDF cuando el usuario hace clic. Si ya existe uno
  // generado para la data actual, se descarga directo (sin re-render).
  const manejarDescarga = () => {
    if (pdf.loading) return;
    if (pdf.url && !pdf.error && firmaPdfRef.current === firma) {
      descargarUrl(pdf.url, nombreArchivo);
      return;
    }
    // Primer clic o la data cambio: marca pendiente y arranca el render
    firmaPdfRef.current = firma;
    setDescargarPendiente(true);
    usarPdf(doc);
  };

  const generando = pdf.loading && descargarPendiente;

  return (
    <div className="fixed inset-0 z-[400] bg-slate-900/55 modal-fondo flex items-stretch sm:items-center justify-center sm:p-4">
      <div className="modal-panel bg-white sm:rounded-2xl shadow-2xl w-full sm:max-w-6xl h-[100dvh] sm:h-auto sm:max-h-[92vh] overflow-hidden flex flex-col">
        {/* HEADER del modal */}
        <div className="flex-shrink-0 px-4 sm:px-5 pt-[max(env(safe-area-inset-top),12px)] pb-3 sm:py-3 flex items-center justify-between border-b border-gray-200 bg-gray-50">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center text-[10px] font-bold">ROL</div>
            <div>
              <h3 className="font-bold text-sm text-gray-800">Parte Diario</h3>
              <p className="text-[11px] text-gray-500">ROL DE SERVICIO · Hospital Regional Policial Arequipa</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={onClose} className="w-10 h-10 grid place-items-center hover:bg-gray-200 rounded-full transition-colors" title="Cerrar" aria-label="Cerrar">
              <X className="w-5 h-5 text-gray-600" />
            </button>
          </div>
        </div>

        {/* CONTROLES mes/dia */}
        <div className="flex-shrink-0 px-4 sm:px-5 py-2.5 border-b border-gray-200 bg-white grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-3 sm:flex-wrap">
          {esAdmin ? (<>
          <label className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-semibold sm:font-normal text-gray-600">
            Mes
            <select
              value={mes}
              onChange={(e) => cambiarMes(e.target.value)}
              className="w-full sm:w-auto h-11 sm:h-auto border border-gray-300 rounded-xl sm:rounded-lg px-2 sm:py-1.5 text-sm sm:text-xs bg-white focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 outline-none"
            >
              {mesesLibro.map((m) => (
                <option key={m} value={m}>{etiquetaMesLibro(m)}</option>
              ))}
            </select>
          </label>

          <label className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-semibold sm:font-normal text-gray-600">
            Dia
            <select
              value={dia}
              onChange={(e) => cambiarDia(e.target.value)}
              className="w-full sm:w-auto h-11 sm:h-auto border border-gray-300 rounded-xl sm:rounded-lg px-2 sm:py-1.5 text-sm sm:text-xs bg-white focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 outline-none"
            >
              {(data?.dias_disponibles || []).map((d) => (
                <option key={d.dia} value={String(d.dia)}>{formatearDia(d.header)}</option>
              ))}
            </select>
          </label>

          </>) : (
            <p className="col-span-2 sm:col-auto text-xs font-semibold text-gray-700">
              Parte de hoy{data ? `: ${formatearDia(data.header_dia)} ${data.mes}` : ''}
            </p>
          )}

          {esAdmin && data && !esParteDeHoy(data) && (
            <button onClick={cargarHoy} disabled={loading}
              className="col-span-2 sm:col-auto h-11 sm:h-auto px-3 sm:py-1.5 rounded-xl sm:rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-700 text-sm sm:text-xs font-bold disabled:opacity-60">
              Ir a hoy
            </button>
          )}

          {/* Descarga PDF — se genera SOLO al hacer clic */}
          {data && (
            <button
              onClick={manejarDescarga}
              disabled={generando}
              className="col-span-2 sm:ml-auto h-11 sm:h-auto px-4 sm:py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl sm:rounded-lg text-sm sm:text-xs font-bold sm:font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60 disabled:cursor-wait"
              title="Genera y descarga el PDF del parte diario"
            >
              {generando ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
              {generando ? 'GENERANDO...' : 'DESCARGAR PDF'}
            </button>
          )}

          {loading && <span className="text-xs text-emerald-600 font-medium">Cargando...</span>}
        </div>

        {/* CONTENIDO con scroll — solo vertical, nunca horizontal */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden p-2 sm:p-4 pb-[max(env(safe-area-inset-bottom),8px)] bg-gray-100">
          {loading && !data ? (
            <div className="flex items-center justify-center h-64">
              <Loader2 className="w-8 h-8 animate-spin text-emerald-600" />
            </div>
          ) : error && !data ? (
            <div className="flex flex-col items-center justify-center h-64 text-center">
              <AlertTriangle className="w-8 h-8 text-red-400 mb-2" />
              <p className="text-sm text-red-500">{error}</p>
              <button
                onClick={() => cargar(mes || '', dia || '')}
                className="mt-3 px-4 py-2 bg-emerald-600 text-white rounded-lg text-xs font-semibold hover:bg-emerald-700"
              >
                Reintentar
              </button>
            </div>
          ) : data ? (
            <>
              <div className="max-w-4xl mx-auto w-full min-w-0">
                <DocumentoRol data={data} />
                <p className="text-center text-[10px] text-gray-400 mt-4">
                  Generado automaticamente · {data.total_personal} personas · {formatearDia(data.header_dia)} {data.mes} · Hospital Regional Policial Arequipa
                </p>
              </div>
              {/* Error de generacion del PDF (si ocurre) */}
              {pdf.error && (
                <div className="fixed bottom-4 left-1/2 -translate-x-1/2 bg-red-50 border border-red-200 text-red-600 text-xs px-4 py-2 rounded-lg shadow flex items-center gap-2">
                  <FileWarning className="w-4 h-4 flex-shrink-0" />
                  No se pudo generar el PDF. Intentalo de nuevo.
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export default ModalParteDiario;