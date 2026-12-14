// src/components/ocr/ModalFrancosInvalidos.jsx
// Trabajadores con 3 o mas francos consecutivos. Tocar uno lleva a su fila.

import React, { useMemo } from 'react';
import { AlertTriangle, ChevronRight, CheckCircle2 } from 'lucide-react';
import ModalBase, { claseBotonSecundario } from '../ui/ModalBase';
import { iniciales } from './constantes';

const ModalFrancosInvalidos = ({ isOpen, onClose, francosInvalidos, personal, onIrAFila }) => {
  const trabajadores = useMemo(() => {
    if (!francosInvalidos || !personal) return [];
    return Object.entries(francosInvalidos).map(([empId, infracciones]) => {
      const emp = personal.find(p => p.id === Number(empId));
      return {
        id: Number(empId),
        nombre: emp?.nombre || `ID: ${empId}`,
        grado: emp?.grado || '',
        area: emp?.area || '',
        infracciones: infracciones.map(inf => ({ inicio: inf.inicio, fin: inf.fin, cantidad: inf.cantidad, dias: inf.dias || [] })),
      };
    }).sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [francosInvalidos, personal]);

  if (!isOpen) return null;

  return (
    <ModalBase
      onClose={onClose}
      titulo="Francos consecutivos"
      subtitulo={`${trabajadores.length} persona(s) · máximo permitido: 2 seguidos`}
      icono={AlertTriangle}
      tono="rojo"
      ancho="sm:max-w-2xl"
      z="z-[300]"
      fondoCuerpo="bg-slate-50"
      pie={(
        <div className="flex items-center gap-3">
          <p className="hidden sm:block text-xs text-slate-500 flex-1">Toque una persona para ir a su fila.</p>
          <button type="button" onClick={onClose} className={`${claseBotonSecundario} w-full sm:w-auto`}>Cerrar</button>
        </div>
      )}
    >
      {trabajadores.length === 0 ? (
        <div className="text-center py-10">
          <CheckCircle2 className="w-12 h-12 mx-auto mb-3 text-emerald-500" />
          <p className="font-bold text-slate-700">Nadie tiene francos de más</p>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {trabajadores.map(trab => (
            <li key={trab.id}>
              <button type="button" onClick={() => onIrAFila(trab.id)}
                className="w-full text-left bg-white border border-red-200 rounded-2xl p-3 active:scale-[0.99] hover:bg-red-50/50 transition">
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-xl bg-red-100 text-red-700 grid place-items-center text-[12px] font-extrabold flex-shrink-0">{iniciales(trab.nombre)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-bold text-slate-900 leading-tight">{trab.nombre}</p>
                    <p className="text-[13px] text-slate-500 truncate">{trab.grado}{trab.area ? ` · ${trab.area}` : ''}</p>
                  </div>
                  <ChevronRight className="w-5 h-5 text-red-300 flex-shrink-0" />
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {trab.infracciones.map((inf, idx) => (
                    <span key={idx} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-50 border border-red-100 text-[12px] text-red-800">
                      <strong>{inf.cantidad} F</strong> · días {inf.inicio}–{inf.fin}
                    </span>
                  ))}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </ModalBase>
  );
};

export default ModalFrancosInvalidos;
