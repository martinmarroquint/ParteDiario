// src/components/ocr/ImpresionRol.jsx
// VERSIÓN FINAL - DESCARGA DIRECTA SIN VISTA PREVIA
import '../../utils/polyfillPdf';
import React, { useState, useMemo } from 'react';
import { PDFDownloadLink } from '@react-pdf/renderer';
import { Loader2, FileDown, Printer } from 'lucide-react';
import ModalBase, { claseBotonPrimario } from '../ui/ModalBase';
import { obtenerCodigoArea, COLOR_PRIMARIO, TURNO_MAP, MESES, ordenarPersonalPorGrado } from './constantes';
import RolPDFDocument from './RolPDFDocument';
import { ahoraLima } from '../../utils/fechaLima';

const generarCodigoVerificacion = (area, mes, anio, responsable, totalPersonal, totalDias) => {
  const datos = `${area}|${mes}|${anio}|${responsable}|${totalPersonal}|${totalDias}|HRPA-PNP`;
  let hash = 0;
  for (let i = 0; i < datos.length; i++) {
    const char = datos.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  const hashAbs = Math.abs(hash).toString(36).toUpperCase().padStart(6, '0');
  return `HRPA-${hashAbs}-${anio}`;
};

const ImpresionRol = ({ 
  isOpen, onClose, area, mes, anio, 
  personal = [], turnos = {}, responsable = ''
}) => {
  const [mostrarLeyenda, setMostrarLeyenda] = useState(true);

  const codigoArea = useMemo(() => obtenerCodigoArea(area), [area]);

  const DIAS = useMemo(() => {
    const diasReales = new Date(anio, mes, 0).getDate();
    return Array.from({ length: diasReales }, (_, i) => i + 1);
  }, [mes, anio]);

  const personalOrdenado = useMemo(() => ordenarPersonalPorGrado(personal), [personal]);

  const calcularHoras = (empId) => {
    let horas = 0;
    DIAS.forEach(dia => {
      const t = TURNO_MAP[turnos[empId]?.[dia] || ''];
      if (t?.horas) horas += t.horas;
    });
    return horas;
  };

  const turnosUsados = useMemo(() => {
    const usados = new Set();
    Object.values(turnos).forEach(emp => 
      Object.values(emp).forEach(codigo => { if (codigo && TURNO_MAP[codigo]) usados.add(codigo); })
    );
    return Array.from(usados).sort();
  }, [turnos]);

  const codigoVerificacion = useMemo(() => 
    generarCodigoVerificacion(area, mes, anio, responsable, personal.length, DIAS.length),
    [area, mes, anio, responsable, personal.length, DIAS.length]
  );

  if (!isOpen) return null;

  const hoy = ahoraLima();
  const fechaStr = `${hoy.getDate()} de ${MESES[hoy.getMonth()]} del ${hoy.getFullYear()}`;
  const horaStr = hoy.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });

  const propsPDF = {
    area, mes, anio, 
    personal: personalOrdenado, 
    turnos, 
    DIAS,
    codigoArea, 
    responsable, 
    codigoVerificacion,
    mostrarLeyenda, 
    turnosUsados, 
    calcularHoras,
    fechaStr, 
    horaStr
  };

  const datos = [
    ['Área', area || '—'],
    ['Mes', `${MESES[mes - 1]} ${anio}`],
    ['Personal', `${personal.length} personas`],
    ['Días', `${DIAS.length} días`],
    ['Responsable', responsable || '—'],
    ['Código de área', codigoArea || 'N/A'],
  ];

  return (
    <ModalBase
      onClose={onClose}
      titulo="Descargar rol de servicio"
      subtitulo={`${area || 'Sin área'} · ${MESES[mes - 1]} ${anio}`}
      icono={Printer}
      ancho="sm:max-w-md"
      z="z-[300]"
      pie={(
        <PDFDownloadLink
          document={<RolPDFDocument {...propsPDF} />}
          fileName={`Rol de Servicio - ${area || 'Sin Area'} - ${new Date().toLocaleDateString('es-PE').replace(/\//g, '-')}.pdf`}
          style={{ textDecoration: 'none', display: 'block' }}
        >
          {({ loading, error }) => (error ? (
            <div role="alert" className="w-full h-12 rounded-xl text-sm font-bold bg-red-50 text-red-700 border border-red-200 grid place-items-center">
              No se pudo generar el PDF. Intente nuevamente.
            </div>
          ) : (
            <span className={`${claseBotonPrimario} w-full ${loading ? '!bg-slate-400' : ''}`} style={loading ? undefined : { backgroundColor: COLOR_PRIMARIO }}>
              {loading ? <><Loader2 className="w-5 h-5 animate-spin" /> Generando PDF…</> : <><FileDown className="w-5 h-5" /> Descargar PDF</>}
            </span>
          ))}
        </PDFDownloadLink>
      )}
    >
      <div className="space-y-4">
        <dl className="grid grid-cols-2 gap-2">
          {datos.map(([k, v]) => (
            <div key={k} className="p-3 rounded-xl bg-slate-50 border border-slate-100 min-w-0">
              <dt className="text-[11px] font-bold uppercase text-slate-500">{k}</dt>
              <dd className="text-[14px] sm:text-sm font-bold text-slate-900 truncate">{v}</dd>
            </div>
          ))}
        </dl>

        <label className="flex items-center gap-3 min-h-[48px] px-3 rounded-xl border border-slate-200 cursor-pointer">
          <input type="checkbox" checked={mostrarLeyenda} onChange={(e) => setMostrarLeyenda(e.target.checked)}
            className="w-5 h-5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500" />
          <span className="text-[15px] sm:text-sm font-semibold text-slate-700">Incluir leyenda de turnos</span>
        </label>

        <div className="rounded-xl bg-slate-50 border border-dashed border-slate-300 p-3 text-center">
          <p className="text-[11px] font-bold uppercase text-slate-500">Código de verificación</p>
          <p className="font-mono text-[15px] font-bold text-slate-800 mt-0.5 break-all">{codigoVerificacion}</p>
        </div>
        <p className="text-[12px] text-slate-500 text-center">En el celular el PDF se guarda en Descargas.</p>
      </div>
    </ModalBase>
  );
};

export default ImpresionRol;