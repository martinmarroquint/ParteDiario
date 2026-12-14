// src/components/ocr/auth/Login.jsx
// Inicio de sesion. Movil primero: cabecera institucional, campos grandes
// (sin zoom en iOS), boton al alcance del pulgar y avisos claros.

import React, { useState, useEffect, useRef } from 'react';
import { User, Lock, Loader2, LogIn, AlertCircle, ShieldCheck, Wifi } from 'lucide-react';
import RecuperarPassword from './RecuperarPassword';
import { apiClient } from '../services/apiClient';
import { CampoClave, claseInput } from '../../ui/ModalBase';

const VERDE = '#188C5D';
const STORAGE_USUARIO = 'ocr_login_usuario';

// Detectar si el backend esta disponible
const BACKEND_DISPONIBLE = !!import.meta.env.VITE_API_URL;

const leerUsuarioRecordado = () => {
  try { return localStorage.getItem(STORAGE_USUARIO) || ''; } catch { return ''; }
};

const Login = ({ onSuccess, loading: loadingProp }) => {
  const recordado = leerUsuarioRecordado();
  const [usuario, setUsuario] = useState(recordado);
  const [contrasena, setContrasena] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [recordar, setRecordar] = useState(!!recordado);
  const [mostrarRecuperacion, setMostrarRecuperacion] = useState(false);
  const [espera, setEspera] = useState(false);
  const [mayusculas, setMayusculas] = useState(false);

  const usuarioRef = useRef(null);
  const claveRef = useRef(null);
  const isLoading = loadingProp || loading;

  // Pre-calentar el backend mientras se escriben las credenciales.
  useEffect(() => {
    if (BACKEND_DISPONIBLE) apiClient.healthCheck().catch(() => {});
  }, []);

  // En PC se enfoca el primer campo vacio. En celular no: el teclado
  // taparia la cabecera apenas se abre la pantalla.
  useEffect(() => {
    if (!window.matchMedia?.('(min-width: 640px)').matches) return;
    (recordado ? claveRef : usuarioRef).current?.focus();
  }, [recordado]);

  // Despues de 15s de espera, muestra un mensaje tranquilizador
  useEffect(() => {
    if (!isLoading) { setEspera(false); return undefined; }
    const t = setTimeout(() => setEspera(true), 15000);
    return () => clearTimeout(t);
  }, [isLoading]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isLoading) return;
    setError('');

    const usuarioTrim = usuario.trim();
    const contrasenaTrim = contrasena.trim();
    if (!usuarioTrim || !contrasenaTrim) { setError('Ingrese su usuario y contraseña'); return; }
    if (usuarioTrim.length < 3) { setError('El usuario debe tener al menos 3 caracteres'); return; }
    if (contrasenaTrim.length < 3) { setError('La contraseña debe tener al menos 3 caracteres'); return; }

    try {
      if (recordar) localStorage.setItem(STORAGE_USUARIO, usuarioTrim);
      else localStorage.removeItem(STORAGE_USUARIO);
    } catch { /* almacenamiento no disponible */ }

    setLoading(true);
    try {
      if (onSuccess) {
        const result = await onSuccess(usuarioTrim, contrasenaTrim);
        if (result === false) {
          setError('Usuario o contraseña incorrectos');
          setContrasena('');
          claveRef.current?.focus();
          setLoading(false);
        } else if (typeof result === 'string') {
          setError(result);
          setLoading(false);
        }
      }
    } catch {
      setError('No se pudo iniciar sesión. Revise su conexión e intente otra vez.');
      setLoading(false);
    }
  };

  const detectarMayusculas = (e) => {
    if (typeof e.getModifierState === 'function') setMayusculas(e.getModifierState('CapsLock'));
  };

  return (
    <>
      <div className="min-h-[100dvh] flex flex-col bg-slate-50 sm:items-center sm:justify-center sm:p-6 sm:bg-[radial-gradient(ellipse_at_top,_#e7f5ee,_#f8fafc_60%)]">
        <div className="w-full sm:max-w-md flex-1 sm:flex-none flex flex-col sm:bg-white sm:rounded-3xl sm:shadow-xl sm:shadow-emerald-900/5 sm:border sm:border-slate-200/70 sm:overflow-hidden">

          {/* Cabecera institucional */}
          <div className="relative text-white px-6 pt-[max(env(safe-area-inset-top),40px)] pb-14 sm:pt-10 sm:pb-12 text-center overflow-hidden"
            style={{ background: `linear-gradient(155deg, ${VERDE} 0%, #11663f 100%)` }}>
            <div className="absolute -top-16 -right-16 w-56 h-56 rounded-full bg-white/5" aria-hidden="true" />
            <div className="absolute -bottom-20 -left-10 w-56 h-56 rounded-full bg-white/5" aria-hidden="true" />
            <div className="relative w-20 h-20 mx-auto rounded-3xl bg-white shadow-lg grid place-items-center">
              <img src="/images/escudo-sanidad.png" alt="Escudo Sanidad PNP" className="w-14 h-14 object-contain"
                onError={(e) => { e.currentTarget.style.display = 'none'; }} />
            </div>
            <h1 className="relative mt-4 text-[22px] font-extrabold tracking-tight">Rol de Servicio PNP</h1>
            <p className="relative mt-1 text-[14px] text-white/80 font-medium">Hospital Regional Policial Arequipa</p>
          </div>

          {/* Formulario */}
          <div className="relative -mt-8 sm:mt-0 flex-1 bg-white rounded-t-[28px] sm:rounded-none px-5 sm:px-8 pt-7 sm:pt-7 pb-[max(env(safe-area-inset-bottom),24px)] sm:pb-8 flex flex-col">
            <h2 className="text-lg font-extrabold text-slate-900">Iniciar sesión</h2>
            <p className="text-[14px] text-slate-500 mt-0.5 mb-5">Ingrese con su usuario (normalmente su DNI).</p>

            <form onSubmit={handleSubmit} className="space-y-4 flex-1 flex flex-col" noValidate>
              <div>
                <label htmlFor="login-usuario" className="block text-[13px] font-bold text-slate-700 mb-1.5">Usuario</label>
                <div className="relative">
                  <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-slate-400 pointer-events-none" />
                  <input
                    id="login-usuario"
                    ref={usuarioRef}
                    type="text"
                    name="username"
                    value={usuario}
                    onChange={(e) => { setUsuario(e.target.value); setError(''); }}
                    placeholder="DNI o usuario"
                    disabled={isLoading}
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="next"
                    onKeyDown={(e) => { if (e.key === 'Enter' && !contrasena) { e.preventDefault(); claveRef.current?.focus(); } }}
                    aria-invalid={!!error}
                    className={`${claseInput} !h-[52px] pl-11`}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="login-clave" className="block text-[13px] font-bold text-slate-700 mb-1.5">Contraseña</label>
                <CampoClave
                  id="login-clave"
                  ref={claveRef}
                  name="password"
                  icono={Lock}
                  value={contrasena}
                  onChange={(e) => { setContrasena(e.target.value); setError(''); }}
                  onKeyUp={detectarMayusculas}
                  onKeyDown={detectarMayusculas}
                  placeholder="Su contraseña"
                  disabled={isLoading}
                  autoComplete="current-password"
                  enterKeyHint="go"
                  error={!!error}
                  className="!h-[52px]"
                />
                {mayusculas && <p className="text-[12px] font-semibold text-amber-700 mt-1.5">Bloq Mayús está activado.</p>}
              </div>

              <div className="flex items-center justify-between gap-3">
                <label className="flex items-center gap-2.5 min-h-[44px] cursor-pointer select-none">
                  <input type="checkbox" checked={recordar} onChange={(e) => setRecordar(e.target.checked)}
                    className="w-5 h-5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500" />
                  <span className="text-[14px] text-slate-600 font-medium">Recordar usuario</span>
                </label>
                <button type="button" onClick={() => setMostrarRecuperacion(true)}
                  className="min-h-[44px] px-1 text-[14px] font-bold text-emerald-700 hover:underline">
                  ¿Olvidó su contraseña?
                </button>
              </div>

              {error && (
                <div role="alert" className="p-3.5 bg-red-50 border border-red-200 rounded-2xl flex items-start gap-2.5 text-[14px] text-red-700">
                  <AlertCircle className="w-5 h-5 flex-shrink-0" />
                  <span className="font-semibold">{error}</span>
                </div>
              )}

              {espera && isLoading && (
                <div role="status" className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-start gap-2.5 text-emerald-800">
                  <Wifi className="w-5 h-5 flex-shrink-0 animate-pulse" />
                  <div>
                    <p className="text-[14px] font-bold">Conectando con el servidor…</p>
                    <p className="text-[13px] mt-0.5 text-emerald-700">La primera conexión puede tardar hasta un minuto. No cierre ni recargue la página.</p>
                  </div>
                </div>
              )}

              <div className="mt-auto pt-2">
                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full h-[54px] text-white rounded-2xl text-[16px] font-extrabold flex items-center justify-center gap-2.5 transition disabled:opacity-60 active:scale-[0.98] shadow-lg shadow-emerald-900/15"
                  style={{ backgroundColor: VERDE }}
                >
                  {isLoading ? <><Loader2 className="w-5 h-5 animate-spin" /> Verificando…</> : <><LogIn className="w-5 h-5" /> Ingresar</>}
                </button>

                {BACKEND_DISPONIBLE ? (
                  <p className="mt-4 text-[12px] text-slate-500 text-center flex items-center justify-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" /> Conexión segura · En el primer ingreso deberá cambiar su contraseña
                  </p>
                ) : (
                  <div className="mt-4 bg-amber-50 border border-amber-200 rounded-2xl p-3 text-center">
                    <p className="text-[13px] text-amber-800"><strong>Modo prueba:</strong> cualquier usuario y contraseña funcionan.</p>
                    <p className="text-[12px] text-amber-700 mt-0.5">Sugerido: admin / admin123</p>
                  </div>
                )}
                <p className="mt-3 text-center text-[11px] text-slate-400">Sistema de Roles PNP · {new Date().getFullYear()}</p>
              </div>
            </form>
          </div>
        </div>
      </div>

      <RecuperarPassword
        isOpen={mostrarRecuperacion}
        onClose={() => setMostrarRecuperacion(false)}
        onVolverLogin={() => setMostrarRecuperacion(false)}
      />
    </>
  );
};

export default Login;
