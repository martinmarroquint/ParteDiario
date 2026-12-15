// src/components/ocr/AvisoMesLejano.jsx
// Franja de aviso cuando se esta viendo un mes que NO es el actual ni el
// proximo (p. ej. DICIEMBRE 2027 estando en diciembre 2026): es la forma mas
// comun de llenar el rol en el mes equivocado. Ofrece ir al proximo mes.
import React from 'react';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import { distanciaMeses, hojaDelMesActual, hojaVecina, nombreMesLegible } from './constantes';

const AvisoMesLejano = ({ hoja, hojasDisponibles = [], onIr, className = '' }) => {
  const d = distanciaMeses(hoja);
  if (d < 2) return null; // mes en curso, proximo o pasados: sin aviso
  const actual = hojaDelMesActual();
  const proximo = hojaVecina(hojasDisponibles, actual, 1);
  return (
    <div role="status" className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-amber-200 bg-amber-50 px-4 py-2 text-[13px] text-amber-900 print:hidden ${className}`}>
      <AlertTriangle className="h-4 w-4 flex-shrink-0 text-amber-600" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        Está viendo <strong>{nombreMesLegible(hoja)}</strong>, a {d} meses de hoy.
        {' '}Verifique que sea el mes que debe llenar.
      </span>
      {proximo && onIr && (
        <button type="button" onClick={() => onIr(proximo)}
          className="flex h-8 items-center gap-1 rounded-lg bg-white px-3 text-[12px] font-bold text-amber-900 ring-1 ring-amber-300 hover:bg-amber-100">
          Ir a {nombreMesLegible(proximo)} (próximo mes) <ArrowRight className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
};

export default AvisoMesLejano;
