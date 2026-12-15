// src/components/ocr/ModalRancho.jsx
// ============================================================
// RANCHO DEL DIA (solo admin)
// Reflejo en vivo de la pestana "RANCHO": misma regla y orden que su QUERY
// (ver services/rancho.js), para cualquier dia, sin tocar A1/B1 del Sheets.
// Se recalcula solo cuando cambia el rol del mes (escucharCambios) y se
// descarga en Excel (.xlsx) con el formato de la relacion.
// ============================================================

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { UtensilsCrossed, ChevronLeft, ChevronRight, RefreshCw, FileSpreadsheet, Loader2, AlertTriangle } from 'lucide-react';
import ModalBase, { claseBotonPrimario, claseBotonSecundario, COLOR_MODAL } from '../ui/ModalBase';
import { readSheet, getSheetMetadata, soloHojasMes, nombreHoja } from './constantes';
import { ahoraLima } from '../../utils/fechaLima';
import { escucharCambios } from './services/tiempoReal';
import { listaRancho, tituloRancho, etiquetaFechaRancho } from './services/rancho';

const pad = (n) => String(n).padStart(2, '0');
const aISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const deISO = (s) => { const [a, m, d] = s.split('-').map(Number); return { anio: a, mes: m, dia: d }; };

async function descargarExcel(lista, fecha) {
  const { default: ExcelJS } = await import('exceljs');
  const { anio, mes, dia } = fecha;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Rol de Servicio HRPA';
  const ws = wb.addWorksheet('RANCHO', {
    pageSetup: {
      paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      horizontalCentered: true, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
      printTitlesRow: '3:3',
    },
  });
  ws.columns = [{ width: 6 }, { width: 14 }, { width: 42 }, { width: 36 }];

  ws.mergeCells('A1:D1');
  const t = ws.getCell('A1');
  t.value = tituloRancho(anio, mes, dia);
  t.font = { bold: true, size: 12 };
  t.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  ws.getRow(1).height = 32;

  const borde = { style: 'thin', color: { argb: 'FF9CA3AF' } };
  const bordes = { top: borde, left: borde, bottom: borde, right: borde };

  const cab = ws.getRow(3);
  cab.values = ['N°', 'GRADO', 'APELLIDOS Y NOMBRES', 'HORARIO'];
  cab.height = 20;
  cab.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF188C5D' } };
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    c.border = bordes;
  });

  lista.forEach((r, i) => {
    const row = ws.getRow(4 + i);
    row.values = [r.n, r.grado, r.nombre, r.horario];
    row.eachCell({ includeEmpty: true }, (c, col) => {
      c.border = bordes;
      c.alignment = { vertical: 'middle', horizontal: col === 1 ? 'center' : 'left' };
      if (i % 2 === 1) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } };
    });
  });

  const filaTotal = ws.getRow(4 + lista.length);
  ws.mergeCells(`A${filaTotal.number}:C${filaTotal.number}`);
  filaTotal.getCell(1).value = 'TOTAL DE RACIONES';
  filaTotal.getCell(1).alignment = { horizontal: 'right' };
  filaTotal.getCell(4).value = lista.length;
  filaTotal.getCell(4).alignment = { horizontal: 'left' };
  filaTotal.font = { bold: true };

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `RANCHO_${etiquetaFechaRancho(anio, mes, dia)}_${anio}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const ModalRancho = ({ onClose }) => {
  const [fechaISO, setFechaISO] = useState(() => aISO(ahoraLima()));
  const [hojas, setHojas] = useState(null);
  const [filas, setFilas] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState(null);
  const [actualizado, setActualizado] = useState(null);
  const [descargando, setDescargando] = useState(false);
  const peticion = useRef(0);

  const fecha = useMemo(() => deISO(fechaISO), [fechaISO]);
  const hoja = nombreHoja(fecha.mes, fecha.anio);
  const hojaExiste = !hojas || hojas.includes(hoja);

  useEffect(() => { getSheetMetadata().then(h => setHojas(soloHojasMes(h))).catch(() => setHojas(null)); }, []);

  const cargar = useCallback(async () => {
    if (!hojaExiste) { setFilas(null); return; }
    const id = ++peticion.current;
    setCargando(true); setError(null);
    try {
      const rows = await readSheet(hoja, 'A:AJ');
      if (id !== peticion.current) return;
      setFilas(rows);
      setActualizado(new Date());
    } catch (e) {
      if (id === peticion.current) setError(e?.message || 'No se pudo leer el rol del mes');
    } finally {
      if (id === peticion.current) setCargando(false);
    }
  }, [hoja, hojaExiste]);

  useEffect(() => { cargar(); }, [cargar]);

  // Siempre al dia: si alguien modifica el rol del mes, se recalcula solo.
  useEffect(() => {
    if (!hojaExiste) return undefined;
    return escucharCambios(hoja, cargar);
  }, [hoja, hojaExiste, cargar]);

  const lista = useMemo(() => (filas ? listaRancho(filas, fecha.dia) : []), [filas, fecha.dia]);

  const moverDia = (delta) => {
    const d = new Date(fecha.anio, fecha.mes - 1, fecha.dia + delta);
    setFechaISO(aISO(d));
  };

  const descargar = async () => {
    setDescargando(true);
    try { await descargarExcel(lista, fecha); }
    catch (e) { setError(`No se pudo generar el Excel: ${e?.message || e}`); }
    finally { setDescargando(false); }
  };

  const titulo = tituloRancho(fecha.anio, fecha.mes, fecha.dia);

  return (
    <ModalBase
      onClose={onClose}
      titulo="Rancho del día"
      subtitulo="Reflejo en vivo de la pestaña RANCHO"
      icono={UtensilsCrossed}
      ancho="sm:max-w-3xl"
      z="z-[520]"
      pantallaCompleta
      pie={(
        <div className="flex gap-2 items-center">
          <span className="hidden sm:inline text-xs text-slate-400">
            {actualizado ? `Actualizado ${actualizado.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} · se actualiza solo` : ''}
          </span>
          <button type="button" onClick={onClose} className={`${claseBotonSecundario} flex-1 sm:flex-none sm:ml-auto`}>Cerrar</button>
          <button type="button" onClick={descargar} disabled={descargando || cargando || !filas || !lista.length}
            className={`${claseBotonPrimario} flex-[2] sm:flex-none`} style={{ backgroundColor: COLOR_MODAL }}>
            {descargando ? <><Loader2 className="w-4 h-4 animate-spin" /> Generando...</> : <><FileSpreadsheet className="w-4 h-4" /> Descargar Excel</>}
          </button>
        </div>
      )}
    >
      <div className="space-y-4">
        {/* Selector de dia */}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => moverDia(-1)} aria-label="Día anterior"
            className="w-10 h-10 grid place-items-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <input type="date" value={fechaISO} onChange={e => e.target.value && setFechaISO(e.target.value)}
            className="h-10 px-3 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/25 focus:border-emerald-500" />
          <button type="button" onClick={() => moverDia(1)} aria-label="Día siguiente"
            className="w-10 h-10 grid place-items-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50">
            <ChevronRight className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => setFechaISO(aISO(ahoraLima()))}
            className="h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50">
            Hoy
          </button>
          <button type="button" onClick={cargar} disabled={cargando} aria-label="Actualizar" title="Actualizar ahora"
            className="w-10 h-10 grid place-items-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-50">
            <RefreshCw className={`w-4 h-4 ${cargando ? 'animate-spin' : ''}`} />
          </button>
          <span className="ml-auto inline-flex items-center gap-1.5 px-3 h-10 rounded-xl bg-emerald-50 text-emerald-800 text-sm font-bold">
            {lista.length} <span className="font-medium text-emerald-700">raciones</span>
          </span>
        </div>

        <h3 className="text-center text-sm font-bold text-slate-800 uppercase">{titulo}</h3>

        {!hojaExiste ? (
          <div className="p-6 text-center text-sm text-slate-500 rounded-xl border border-dashed border-slate-200">
            No existe la pestaña <strong>{hoja}</strong> en el libro.
          </div>
        ) : error ? (
          <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2 text-sm font-semibold text-red-700" role="alert">
            <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" /><span>{error}</span>
          </div>
        ) : !filas && cargando ? (
          <div className="py-16 grid place-items-center"><Loader2 className="w-8 h-8 animate-spin text-emerald-600" /></div>
        ) : (
          <div className="rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-white" style={{ backgroundColor: COLOR_MODAL }}>
                  <th className="px-2 py-2 text-center w-10">N°</th>
                  <th className="px-2 py-2 text-left w-28">GRADO</th>
                  <th className="px-2 py-2 text-left">APELLIDOS Y NOMBRES</th>
                  <th className="px-2 py-2 text-left">HORARIO</th>
                </tr>
              </thead>
              <tbody className={cargando ? 'opacity-60' : ''}>
                {lista.length === 0 ? (
                  <tr><td colSpan={4} className="px-3 py-8 text-center text-slate-400">Nadie con rancho este día.</td></tr>
                ) : lista.map(r => (
                  <tr key={r.n} className="border-t border-slate-100 even:bg-slate-50/60">
                    <td className="px-2 py-1.5 text-center text-slate-400 font-mono">{r.n}</td>
                    <td className="px-2 py-1.5 font-semibold text-slate-600 whitespace-nowrap">{r.grado}</td>
                    <td className="px-2 py-1.5 text-slate-800">{r.nombre}</td>
                    <td className="px-2 py-1.5 text-slate-600">{r.horario}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </ModalBase>
  );
};

export default ModalRancho;
