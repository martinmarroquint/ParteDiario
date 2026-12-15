// src/components/ocr/ConfirmarRolIncompleto.jsx
// Aviso al ENTREGAR el rol con celdas en blanco: el parte diario de esos dias
// quedaria incompleto. No bloquea: el jefe puede volver a completar (opcion
// recomendada) o entregar de todos modos.
//
//   const [confirmarIncompleto, avisoIncompleto] = useConfirmarRolIncompleto();
//   if (!(await confirmarIncompleto(vacias))) return;   // vacias = celdasVaciasDelArea(...)
//   ...render: {avisoIncompleto}
import React, { useCallback, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import ModalBase, { claseBotonPrimario, claseBotonSecundario } from '../ui/ModalBase';
import { COLOR_PRIMARIO } from './constantes';

/** "3, 4, 5, 9" -> "3–5, 9" (rangos para que la lista sea corta). */
export const rangosDeDias = (dias) => {
  const partes = [];
  let ini = null;
  let prev = null;
  for (const d of [...dias].sort((a, b) => a - b)) {
    if (ini === null) { ini = d; prev = d; continue; }
    if (d === prev + 1) { prev = d; continue; }
    partes.push(ini === prev ? `${ini}` : `${ini}–${prev}`);
    ini = d; prev = d;
  }
  if (ini !== null) partes.push(ini === prev ? `${ini}` : `${ini}–${prev}`);
  return partes.join(', ');
};

const ModalRolIncompleto = ({ vacias, onVolver, onContinuar }) => {
  const celdas = vacias.reduce((n, v) => n + v.dias.length, 0);
  return (
    <ModalBase
      onClose={onVolver}
      titulo="El rol tiene celdas en blanco"
      subtitulo={`${celdas} ${celdas === 1 ? 'celda' : 'celdas'} sin turno · ${vacias.length} ${vacias.length === 1 ? 'persona' : 'personas'}`}
      icono={AlertTriangle}
      tono="rojo"
      ancho="sm:max-w-lg"
      z="z-[600]"
      pie={(
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onContinuar} className={claseBotonSecundario}>
            Entregar de todos modos
          </button>
          <button type="button" onClick={onVolver} className={claseBotonPrimario} style={{ backgroundColor: COLOR_PRIMARIO }} autoFocus>
            Volver a completar
          </button>
        </div>
      )}
    >
      <p className="text-[14px] sm:text-[13px] leading-relaxed text-slate-700">
        <strong>No deben quedar celdas en blanco.</strong> Si entrega así, el parte diario de esos días
        quedará incompleto. ¿Quiere continuar?
      </p>
      <ul className="mt-3 max-h-[45vh] divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
        {vacias.map(({ emp, dias }) => (
          <li key={emp.id} className="flex items-start justify-between gap-3 px-3 py-2">
            <span className="min-w-0 text-[13px] font-semibold text-slate-800">
              <span className="block truncate">{[emp.grado, emp.nombre].filter(Boolean).join(' ')}</span>
              <span className="block text-[12px] font-normal text-slate-500">Días: {rangosDeDias(dias)}</span>
            </span>
            <span className="flex-shrink-0 rounded-md bg-red-50 px-2 py-0.5 text-[12px] font-bold tabular-nums text-red-700">
              {dias.length}
            </span>
          </li>
        ))}
      </ul>
    </ModalBase>
  );
};

/** Devuelve [confirmar(vacias) -> Promise<boolean>, elemento a renderizar]. */
export const useConfirmarRolIncompleto = () => {
  const [vacias, setVacias] = useState(null);
  const resolverRef = useRef(null);

  const confirmar = useCallback((lista) => {
    if (!lista?.length) return Promise.resolve(true);
    return new Promise((resolve) => {
      resolverRef.current = resolve;
      setVacias(lista);
    });
  }, []);

  const responder = (valor) => {
    setVacias(null);
    resolverRef.current?.(valor);
    resolverRef.current = null;
  };

  const elemento = vacias
    ? <ModalRolIncompleto vacias={vacias} onVolver={() => responder(false)} onContinuar={() => responder(true)} />
    : null;
  return [confirmar, elemento];
};

export default useConfirmarRolIncompleto;
