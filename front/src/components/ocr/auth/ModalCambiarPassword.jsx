// src/components/ocr/auth/ModalCambiarPassword.jsx
// Cambiar la contrasena del usuario autenticado.

import React, { useState, useEffect, useRef } from 'react';
import { Loader2, Key, CheckCircle2, Lock } from 'lucide-react';
import ModalBase, {
  CampoClave, MedidorClave, Aviso, claseLabel, claseBotonPrimario, claseBotonSecundario, COLOR_MODAL,
} from '../../ui/ModalBase';

const ModalCambiarPassword = ({
  isOpen,
  onClose,
  onCambiarPassword,
  usuarioNombre = '',
}) => {
  const [passwordActual, setPasswordActual] = useState('');
  const [passwordNueva, setPasswordNueva] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [ver, setVer] = useState(false);
  const [error, setError] = useState('');
  const [exito, setExito] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setPasswordActual('');
      setPasswordNueva('');
      setConfirmPassword('');
      setError('');
      setExito(false);
      setGuardando(false);
      setVer(false);
      if (window.matchMedia?.('(min-width: 640px)').matches) setTimeout(() => inputRef.current?.focus(), 120);
    }
  }, [isOpen]);

  const handleSubmit = async (e) => {
    e?.preventDefault();
    setError('');
    if (!passwordActual || passwordActual.length < 3) { setError('Ingrese su contraseña actual'); return; }
    if (!passwordNueva || passwordNueva.length < 6) { setError('La nueva contraseña debe tener al menos 6 caracteres'); return; }
    if (passwordNueva !== confirmPassword) { setError('Las contraseñas nuevas no coinciden'); return; }
    if (passwordNueva === passwordActual) { setError('La nueva contraseña debe ser diferente a la actual'); return; }

    setGuardando(true);
    try {
      const result = await onCambiarPassword(passwordActual, passwordNueva);
      if (result?.success) {
        setExito(true);
        setTimeout(() => onClose(), 1800);
      } else {
        setError(result?.error || 'No se pudo cambiar la contraseña');
      }
    } catch (err) {
      setError(err.message || 'No se pudo cambiar la contraseña');
    } finally {
      setGuardando(false);
    }
  };

  if (!isOpen) return null;
  const noCoinciden = confirmPassword && passwordNueva !== confirmPassword;

  return (
    <ModalBase
      onClose={onClose}
      bloqueado={guardando}
      titulo="Cambiar contraseña"
      subtitulo={usuarioNombre || 'Mi cuenta'}
      icono={Key}
      ancho="sm:max-w-md"
      z="z-[500]"
      pie={exito ? null : (
        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={guardando} className={`${claseBotonSecundario} flex-1 sm:flex-none`}>Cancelar</button>
          <button type="button" onClick={handleSubmit} disabled={guardando} className={`${claseBotonPrimario} flex-[2] sm:flex-none sm:ml-auto`} style={{ backgroundColor: COLOR_MODAL }}>
            {guardando ? <><Loader2 className="w-4 h-4 animate-spin" /> Actualizando...</> : <><Lock className="w-4 h-4" /> Cambiar contraseña</>}
          </button>
        </div>
      )}
    >
      {exito ? (
        <div className="py-8 text-center" role="status">
          <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 grid place-items-center mx-auto mb-3">
            <CheckCircle2 className="w-9 h-9" />
          </div>
          <p className="text-lg font-extrabold text-slate-900">Contraseña actualizada</p>
          <p className="text-sm text-slate-500 mt-1">Úsela la próxima vez que inicie sesión.</p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Campo oculto para que el gestor de contrasenas asocie la cuenta */}
          <input type="text" name="username" autoComplete="username" value={usuarioNombre} readOnly hidden />
          <div>
            <label htmlFor="cp-actual" className={claseLabel}>Contraseña actual</label>
            <CampoClave id="cp-actual" ref={inputRef} value={passwordActual} autoComplete="current-password"
              onChange={e => { setPasswordActual(e.target.value); setError(''); }}
              placeholder="Su contraseña actual" disabled={guardando} visible={ver} onVisible={setVer} />
          </div>
          <div>
            <label htmlFor="cp-nueva" className={claseLabel}>Nueva contraseña</label>
            <CampoClave id="cp-nueva" value={passwordNueva} autoComplete="new-password"
              onChange={e => { setPasswordNueva(e.target.value); setError(''); }}
              placeholder="Mínimo 6 caracteres" disabled={guardando} visible={ver} onVisible={setVer} />
            <MedidorClave clave={passwordNueva} />
          </div>
          <div>
            <label htmlFor="cp-confirmar" className={claseLabel}>Repetir nueva contraseña</label>
            <CampoClave id="cp-confirmar" value={confirmPassword} autoComplete="new-password"
              onChange={e => { setConfirmPassword(e.target.value); setError(''); }}
              placeholder="Escríbala otra vez" disabled={guardando} visible={ver} onVisible={setVer} error={noCoinciden} />
            {noCoinciden && <p className="text-[13px] text-red-600 mt-1.5">No coincide con la nueva contraseña.</p>}
          </div>
          {error && <Aviso>{error}</Aviso>}
          <p className="text-[12px] text-slate-500">Consejo: combine letras y números, y no use su DNI.</p>
          <button type="submit" className="hidden" tabIndex={-1} aria-hidden="true" />
        </form>
      )}
    </ModalBase>
  );
};

export default ModalCambiarPassword;
