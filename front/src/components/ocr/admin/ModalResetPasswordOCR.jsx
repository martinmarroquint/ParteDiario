// src/components/ocr/admin/ModalResetPasswordOCR.jsx
// Restablecer la contrasena de un usuario (lo hace el admin).
// Al confirmar, el panel muestra las credenciales para entregarlas.
import React, { useState, useEffect, useRef } from 'react';
import { Loader2, Key, IdCard, Shuffle } from 'lucide-react';
import ModalBase, {
  CampoClave, MedidorClave, Aviso, claseLabel, claseBotonPrimario, claseBotonSecundario, COLOR_MODAL,
} from '../../ui/ModalBase';

const generarClave = () => {
  // Sin caracteres que se confunden al dictar (0/O, 1/l/I).
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const arr = new Uint32Array(10);
  (window.crypto || window.msCrypto).getRandomValues(arr);
  return Array.from(arr, n => chars[n % chars.length]).join('');
};

const ModalResetPasswordOCR = ({ isOpen, onClose, onGuardar, usuario }) => {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [ver, setVer] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const passwordRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setPassword('');
      setConfirmPassword('');
      setError('');
      setVer(false);
      // En celular no se abre el teclado solo: tapa la mitad del modal.
      if (window.matchMedia?.('(min-width: 640px)').matches) setTimeout(() => passwordRef.current?.focus(), 120);
    }
  }, [isOpen]);

  const usarValor = (valor) => {
    setPassword(valor);
    setConfirmPassword(valor);
    setError('');
    setVer(true);
  };

  const usarDNI = () => {
    const base = (usuario?.dni || usuario?.usuario || '').toString().trim();
    if (!base) { setError('Este usuario no tiene DNI ni nombre de usuario para usar como contraseña'); return; }
    usarValor(base);
  };

  const handleSubmit = async (e) => {
    e?.preventDefault();
    setError('');
    if (password.length < 6) { setError('La contraseña debe tener al menos 6 caracteres'); return; }
    if (password !== confirmPassword) { setError('Las contraseñas no coinciden'); return; }
    setGuardando(true);
    try {
      await onGuardar(usuario.id, password);
    } catch (err) {
      setError(err.message || 'Error al restablecer la contraseña');
    } finally {
      setGuardando(false);
    }
  };

  if (!isOpen || !usuario) return null;
  const dniDisponible = !!(usuario?.dni || usuario?.usuario);
  const noCoinciden = confirmPassword && password !== confirmPassword;

  return (
    <ModalBase
      onClose={onClose}
      bloqueado={guardando}
      titulo="Restablecer contraseña"
      subtitulo={usuario.nombre}
      icono={Key}
      ancho="sm:max-w-md"
      z="z-[550]"
      pie={(
        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={guardando} className={`${claseBotonSecundario} flex-1 sm:flex-none`}>Cancelar</button>
          <button type="button" onClick={handleSubmit} disabled={guardando} className={`${claseBotonPrimario} flex-[2] sm:flex-none sm:ml-auto`} style={{ backgroundColor: COLOR_MODAL }}>
            {guardando ? <><Loader2 className="w-4 h-4 animate-spin" /> Restableciendo...</> : <><Key className="w-4 h-4" /> Restablecer</>}
          </button>
        </div>
      )}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-2 text-[13px]">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 min-w-0">
            <p className="text-[11px] font-bold uppercase text-slate-500">Usuario</p>
            <p className="font-mono font-bold text-slate-900 truncate">{usuario.usuario}</p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 min-w-0">
            <p className="text-[11px] font-bold uppercase text-slate-500">DNI</p>
            <p className="font-mono font-bold text-slate-900 truncate">{usuario.dni || '—'}</p>
          </div>
        </div>

        <div>
          <p className={claseLabel}>Opciones rápidas</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={usarDNI} disabled={!dniDisponible || guardando}
              className="h-11 rounded-xl border border-slate-200 bg-white text-[13px] font-bold text-slate-700 flex items-center justify-center gap-1.5 active:scale-95 disabled:opacity-40">
              <IdCard className="w-4 h-4" /> Usar su DNI
            </button>
            <button type="button" onClick={() => usarValor(generarClave())} disabled={guardando}
              className="h-11 rounded-xl border border-emerald-200 bg-emerald-50 text-[13px] font-bold text-emerald-700 flex items-center justify-center gap-1.5 active:scale-95 disabled:opacity-40">
              <Shuffle className="w-4 h-4" /> Generar segura
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="rp-nueva" className={claseLabel}>Nueva contraseña</label>
          <CampoClave id="rp-nueva" ref={passwordRef} value={password} mono autoComplete="new-password"
            onChange={e => { setPassword(e.target.value); setError(''); }}
            placeholder="Mínimo 6 caracteres" disabled={guardando} visible={ver} onVisible={setVer} />
          <MedidorClave clave={password} />
        </div>

        <div>
          <label htmlFor="rp-confirmar" className={claseLabel}>Confirmar contraseña</label>
          <CampoClave id="rp-confirmar" value={confirmPassword} mono autoComplete="new-password"
            onChange={e => { setConfirmPassword(e.target.value); setError(''); }}
            placeholder="Repita la contraseña" disabled={guardando} visible={ver} onVisible={setVer} error={noCoinciden} />
          {noCoinciden && <p className="text-[13px] text-red-600 mt-1.5">No coincide con la nueva contraseña.</p>}
        </div>

        {error && <Aviso>{error}</Aviso>}
        <p className="text-[12px] text-slate-500">El usuario deberá cambiarla al iniciar sesión.</p>
        <button type="submit" className="hidden" tabIndex={-1} aria-hidden="true" />
      </form>
    </ModalBase>
  );
};

export default ModalResetPasswordOCR;
