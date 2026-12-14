// src/components/ocr/auth/RecuperarPassword.jsx
// Informativo: como recuperar el acceso (lo restablece el administrador).

import React from 'react';
import { ShieldQuestion, ArrowLeft, UserCog, IdCard, KeyRound } from 'lucide-react';
import ModalBase, { claseBotonPrimario, COLOR_MODAL } from '../../ui/ModalBase';

const PASOS = [
  { icono: UserCog, titulo: 'Contacte al administrador', texto: 'Comuníquese con el encargado del sistema de su unidad.' },
  { icono: IdCard, titulo: 'Indique su DNI', texto: 'Su usuario de ingreso normalmente es su número de DNI.' },
  { icono: KeyRound, titulo: 'Reciba una clave temporal', texto: 'Al ingresar, el sistema le pedirá crear una nueva contraseña.' },
];

const RecuperarPassword = ({ isOpen, onClose, onVolverLogin }) => {
  if (!isOpen) return null;
  return (
    <ModalBase
      onClose={onClose}
      titulo="¿Olvidó su contraseña?"
      subtitulo="El administrador restablece el acceso"
      icono={ShieldQuestion}
      ancho="sm:max-w-md"
      z="z-[500]"
      pie={(
        <button type="button" onClick={onVolverLogin} className={`${claseBotonPrimario} w-full`} style={{ backgroundColor: COLOR_MODAL }}>
          <ArrowLeft className="w-5 h-5" /> Volver al inicio de sesión
        </button>
      )}
    >
      <ol className="space-y-3">
        {PASOS.map(({ icono: Icono, titulo, texto }, i) => (
          <li key={titulo} className="flex gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-100">
            <span className="relative w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-700 grid place-items-center flex-shrink-0">
              <Icono className="w-5 h-5" />
              <span className="absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full bg-white border border-emerald-200 text-[11px] font-extrabold text-emerald-700 grid place-items-center">{i + 1}</span>
            </span>
            <span className="min-w-0">
              <span className="block text-[15px] sm:text-sm font-bold text-slate-900">{titulo}</span>
              <span className="block text-[13px] text-slate-500 mt-0.5">{texto}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-[13px] text-slate-500 text-center">Hospital Regional Policial Arequipa · Administrador OCR</p>
    </ModalBase>
  );
};

export default RecuperarPassword;
