// src/components/ocr/PantallaSeleccion.jsx
// VERSION FINAL - CON VACACIONES + DESCANSO MEDICO + CONSULTA TURNOS + PARTE DIARIO
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { 
  Search, Loader2, AlertTriangle, User,
  Shield, MapPin, X, Calendar, ChevronRight,
  LogIn, Eye, Key, CheckCircle2, FileText, Umbrella, ArrowRightLeft
} from 'lucide-react';
import { 
  COLOR_PRIMARIO, TURNO_MAP, MESES, 
  NOMBRE_A_CODIGO, DEFAULT_GOOGLE_CONFIG, mesDeHoja, anioDeHoja, etiquetaHoja, resolverHojaActiva, soloHojasMes,
  readSheet, getSheetMetadata, iniciales
} from './constantes';
import apiClient from './services/apiClient';
import ModalBase, { CampoClave, Aviso, claseInput, claseBotonPrimario, claseBotonSecundario } from '../ui/ModalBase';
import { VistaMiRol } from './movil/MovilUI';

const PantallaSeleccion = ({ onIngresar, areas, responsables, cargando, onRegistrarDescanso, onRegistrarVacaciones, onAbrirParteDiario, onAbrirCambiosTurno }) => {
  const [areaSeleccionada, setAreaSeleccionada] = useState('');
  const [responsable, setResponsable] = useState('');
  const [error, setError] = useState('');
  
  const [busquedaResponsable, setBusquedaResponsable] = useState('');
  const [mostrarDropdownResponsable, setMostrarDropdownResponsable] = useState(false);
  const dropdownResponsableRef = useRef(null);
  
  const [busquedaArea, setBusquedaArea] = useState('');
  const [mostrarDropdownArea, setMostrarDropdownArea] = useState(false);
  const dropdownAreaRef = useRef(null);
  
  const [mostrarModalClave, setMostrarModalClave] = useState(false);
  const [claveAdmin, setClaveAdmin] = useState('');
  const [claveError, setClaveError] = useState('');
  const [claveMostrada, setClaveMostrada] = useState(false);
  const claveRef = useRef(null);

  const [mostrarConsulta, setMostrarConsulta] = useState(false);
  const [busquedaConsulta, setBusquedaConsulta] = useState('');
  const [personaConsulta, setPersonaConsulta] = useState(null);
  const [turnosConsulta, setTurnosConsulta] = useState({});
  const [personalConsulta, setPersonalConsulta] = useState([]);
  const [cargandoConsulta, setCargandoConsulta] = useState(false);
  const [errorConsulta, setErrorConsulta] = useState('');

  const [mesConsulta, setMesConsulta] = useState(() => new Date().getMonth() + 1);
  const [hojasConsulta, setHojasConsulta] = useState([]);
  const [hojaConsultaSeleccionada, setHojaConsultaSeleccionada] = useState('');
  const [anioConsulta, setAnioConsulta] = useState(new Date().getFullYear());

  const limpiarStorage = () => {
    Object.keys(localStorage).forEach(key => {
      if (key.startsWith('ocr_')) localStorage.removeItem(key);
    });
    Object.keys(sessionStorage).forEach(key => {
      if (key.startsWith('ocr_')) sessionStorage.removeItem(key);
    });
  };

  useEffect(() => {
    try {
      const config = localStorage.getItem('ocr_google_config');
      if (config) {
        const parsed = JSON.parse(config);
        if (!parsed.sheetId || !parsed.apiKey || !parsed.appsScriptUrl) {
          console.warn('Configuracion incompleta, limpiando...');
          limpiarStorage();
        }
      }
      const estados = localStorage.getItem('ocr_estados_areas');
      if (estados) {
        JSON.parse(estados);
      }
    } catch { console.warn('Storage corrupto detectado, limpiando...'); limpiarStorage(); }
  }, []);

  useEffect(() => {
    const h = (e) => {
      if (dropdownResponsableRef.current && !dropdownResponsableRef.current.contains(e.target)) setMostrarDropdownResponsable(false);
      if (dropdownAreaRef.current && !dropdownAreaRef.current.contains(e.target)) setMostrarDropdownArea(false);
    };
    document.addEventListener('mousedown', h);
    document.addEventListener('touchstart', h);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('touchstart', h); };
  }, []);

  useEffect(() => { if (mostrarModalClave && claveRef.current) setTimeout(() => claveRef.current?.focus(), 100); }, [mostrarModalClave]);

  const configConsultaRef = useRef(DEFAULT_GOOGLE_CONFIG);

  const cargarTurnosConsulta = useCallback((hoja) => {
    setCargandoConsulta(true);
    setErrorConsulta('');
    setPersonaConsulta(null);
    setBusquedaConsulta('');
    const mesR = mesDeHoja(hoja);
    const anioR = anioDeHoja(hoja);
    setMesConsulta(mesR);
    setAnioConsulta(anioR);
    setHojaConsultaSeleccionada(hoja);
    const totalDias = new Date(anioR, mesR, 0).getDate();
    readSheet(hoja, 'A:AJ')
      .then(rows => {
        if (rows.length < 2) { setPersonalConsulta([]); setTurnosConsulta({}); setErrorConsulta(`Sin datos en la hoja ${hoja}`); return; }
        const todos = [], tObj = {};
        for (let i = 1; i < rows.length; i++) {
          const cols = rows[i]; if (!cols || cols.length < 3) continue;
          todos.push({ id: i, dni: (cols[0]||'').trim(), grado: (cols[1]||'').trim(), nombre: (cols[2]||'').trim(), area: (cols[3]||'').trim() });
          const te = {};
          for (let d = 0; d < totalDias; d++) {
            const val = (cols[5+d]||'').trim();
            let codigo = TURNO_MAP[val] ? val : NOMBRE_A_CODIGO[val];
            if (!codigo && val) {
              const valNormalizado = val.replace(/🥳|🎂/g, '').trim().toUpperCase();
              if (valNormalizado.includes('CUMPLEAÑOS') || valNormalizado.includes('CUMPLEANOS')) codigo = '🎂';
            }
            te[d+1] = codigo || '';
          }
          tObj[i] = te;
        }
        setPersonalConsulta(todos); setTurnosConsulta(tObj);
      })
      .catch(err => setErrorConsulta(err.message))
      .finally(() => setCargandoConsulta(false));
  }, [anioConsulta]);

  useEffect(() => {
    if (!mostrarConsulta) return;
    Promise.resolve().then(() => {
      setCargandoConsulta(true);
      setErrorConsulta('');
      setHojasConsulta([]);
      getSheetMetadata()
        .then(h => setHojasConsulta(soloHojasMes(h)))
        .catch(() => { /* sin permisos de listado: igual se consulta la hoja activa */ });
      resolverHojaActiva(DEFAULT_GOOGLE_CONFIG, DEFAULT_GOOGLE_CONFIG.sheetName)
        .then(hoja => cargarTurnosConsulta(hoja))
        .catch(err => { setErrorConsulta(err.message); setCargandoConsulta(false); });
    });
  }, [mostrarConsulta, cargarTurnosConsulta]);

  const verificarClave = async () => {
    setClaveError('');
    try {
      const result = await apiClient.validateAdminKey(claveAdmin);
      if (result.valido) {
        setMostrarModalClave(false);
        setClaveAdmin('');
        onIngresar('ADMIN', 'Administrador', true);
      } else {
        setClaveError('Clave incorrecta');
        setClaveAdmin('');
      }
    } catch {
      setClaveError('Error de conexion');
      setClaveAdmin('');
    }
  };

  const areasDisponibles = useMemo(() => areas.filter(a => a !== 'TODAS'), [areas]);
  const areasFiltradas = useMemo(() => {
    if (!busquedaArea.trim()) return areasDisponibles;
    return areasDisponibles.filter(a => a.toLowerCase().includes(busquedaArea.toLowerCase().trim()));
  }, [areasDisponibles, busquedaArea]);

  const responsablesFiltrados = useMemo(() => {
    let r = responsables;
    if (busquedaResponsable.trim()) { 
      const t = busquedaResponsable.toLowerCase(); 
      r = r.filter(r => r.nombre.toLowerCase().includes(t) || r.grado?.toLowerCase().includes(t)); 
    }
    return r.slice(0, 30);
  }, [responsables, busquedaResponsable]);

  const personalFiltradoConsulta = useMemo(() => {
    if (!busquedaConsulta.trim()) return personalConsulta.slice(0, 30);
    const t = busquedaConsulta.toLowerCase();
    return personalConsulta.filter(p => p.nombre?.toLowerCase().includes(t) || p.grado?.toLowerCase().includes(t) || p.dni?.includes(t)).slice(0, 30);
  }, [personalConsulta, busquedaConsulta]);


  const handleIngresar = () => {
    if (!areaSeleccionada) { setError('Seleccione un area'); return; }
    if (!responsable.trim()) { setError('Seleccione un responsable'); return; }
    onIngresar(areaSeleccionada, responsable.trim(), false);
  };

  const handleLimpiarCache = () => {
    limpiarStorage();
    window.location.reload();
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gray-50">
      
      <div className="w-full max-w-md">
        <div className="bg-white rounded-2xl shadow-lg overflow-hidden border border-gray-100">
          
          <div className="bg-white">
            <div className="flex flex-col items-center pt-10 pb-6">
              <div className="w-20 h-20 rounded-xl bg-white border border-gray-200 flex items-center justify-center mb-5 shadow-sm">
                <img 
                  src="/images/escudo-sanidad.png" 
                  alt="Escudo Sanidad PNP" 
                  className="w-14 h-14 object-contain" 
                  onError={(e) => { e.target.style.display = 'none'; }}
                />
              </div>
              <h1 className="text-xl font-bold text-gray-800 tracking-tight">Rol de Servicio PNP</h1>
              <p className="text-gray-500 text-sm mt-1.5 font-medium">Hospital Regional Policial Arequipa</p>
            </div>
            <div className="h-1 w-full" style={{ backgroundColor: COLOR_PRIMARIO }} />
          </div>

          <div className="px-6 py-6 space-y-5">
            
            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Area</label>
              <div className="relative" ref={dropdownAreaRef}>
                <div className="relative">
                  <MapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input 
                    type="text" 
                    value={areaSeleccionada || busquedaArea}
                    onChange={(e) => { setBusquedaArea(e.target.value); setAreaSeleccionada(''); setMostrarDropdownArea(true); setError(''); }}
                    onFocus={() => { setMostrarDropdownArea(true); if (areaSeleccionada) setBusquedaArea(''); }}
                    placeholder="Buscar o seleccionar area..."
                    autoComplete="off"
                    className="w-full pl-10 pr-10 py-3 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-400 transition-all bg-white hover:border-gray-300" 
                  />
                  {(busquedaArea || areaSeleccionada) && (
                    <button 
                      onClick={() => { setAreaSeleccionada(''); setBusquedaArea(''); }}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1 rounded-full hover:bg-gray-100"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
                {mostrarDropdownArea && (
                  <div className="absolute top-full mt-2 w-full bg-white border border-gray-200 rounded-xl shadow-xl z-50 max-h-56 overflow-hidden">
                    <div className="px-4 py-2.5 bg-gray-50 border-b text-xs font-medium text-gray-500">{areasFiltradas.length} areas</div>
                    <div className="overflow-y-auto max-h-44">
                      {areasFiltradas.length > 0 ? areasFiltradas.map(area => {
                        const sel = areaSeleccionada === area;
                        return (
                          <button 
                            key={area} 
                            onClick={() => { setAreaSeleccionada(area); setBusquedaArea(area); setMostrarDropdownArea(false); }}
                            className={`w-full text-left px-4 py-3 flex items-center gap-3 transition-colors border-b border-gray-50 last:border-b-0 ${sel ? 'bg-emerald-50' : 'hover:bg-gray-50'}`}
                          >
                            <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${sel ? 'bg-emerald-500 text-white' : 'bg-gray-100 text-gray-500'}`}>
                              <MapPin className="w-4 h-4" />
                            </div>
                            <span className={`text-sm truncate font-medium ${sel ? 'text-emerald-700' : 'text-gray-700'}`}>{area}</span>
                            {sel && <CheckCircle2 className="w-4 h-4 text-emerald-500 ml-auto flex-shrink-0" />}
                          </button>
                        );
                      }) : <div className="p-6 text-center text-sm text-gray-400">Sin resultados</div>}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Responsable</label>
              <div className="relative" ref={dropdownResponsableRef}>
                <div className="relative">
                  <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input 
                    type="text" 
                    value={responsable || busquedaResponsable}
                    onChange={(e) => { setBusquedaResponsable(e.target.value); setResponsable(''); setMostrarDropdownResponsable(true); }}
                    onFocus={() => { setMostrarDropdownResponsable(true); if (responsable) setBusquedaResponsable(''); }}
                    placeholder="Buscar responsable..."
                    autoComplete="off"
                    className="w-full pl-10 pr-10 py-3 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-400 transition-all bg-white hover:border-gray-300" 
                  />
                  {(busquedaResponsable || responsable) && (
                    <button 
                      onClick={() => { setResponsable(''); setBusquedaResponsable(''); }}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1 rounded-full hover:bg-gray-100"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
                {mostrarDropdownResponsable && (
                  <div className="absolute top-full mt-2 w-full bg-white border border-gray-200 rounded-xl shadow-xl z-50 max-h-56 overflow-hidden">
                    <div className="px-4 py-2.5 bg-gray-50 border-b text-xs font-medium text-gray-500">{responsablesFiltrados.length} resultados</div>
                    <div className="overflow-y-auto max-h-44">
                      {responsablesFiltrados.length > 0 ? responsablesFiltrados.map((r, i) => {
                        const sel = responsable === r.nombre;
                        return (
                          <button 
                            key={i} 
                            onClick={() => { setResponsable(r.nombre); setBusquedaResponsable(`${r.grado||''} ${r.nombre}`); setMostrarDropdownResponsable(false); }}
                            className={`w-full text-left px-4 py-3 flex items-center gap-3 transition-colors border-b border-gray-50 last:border-b-0 ${sel ? 'bg-emerald-50' : 'hover:bg-gray-50'}`}
                          >
                            <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${sel ? 'bg-emerald-500 text-white' : 'bg-gray-100 text-gray-500'}`}>
                              <User className="w-4 h-4" />
                            </div>
                            <div>
                              <p className={`text-sm font-medium ${sel ? 'text-emerald-700' : 'text-gray-700'}`}>{r.nombre}</p>
                              <p className="text-xs text-gray-400">{r.grado}{r.area ? ` - ${r.area}` : ''}</p>
                            </div>
                            {sel && <CheckCircle2 className="w-4 h-4 text-emerald-500 ml-auto flex-shrink-0" />}
                          </button>
                        );
                      }) : <div className="p-6 text-center text-sm text-gray-400">Sin resultados</div>}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {error && (
              <div className="p-3.5 bg-red-50 border border-red-100 rounded-xl flex items-center gap-2.5 text-sm text-red-600">
                <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                <span className="font-medium">{error}</span>
              </div>
            )}

            <button 
              onClick={handleIngresar} 
              disabled={cargando}
              className="w-full py-3.5 text-white rounded-xl text-base font-bold flex items-center justify-center gap-2.5 transition-all disabled:opacity-50 active:scale-[0.98] shadow-md hover:shadow-lg"
              style={{ backgroundColor: COLOR_PRIMARIO }}
            >
              {cargando ? <Loader2 className="w-5 h-5 animate-spin" /> : <><LogIn className="w-5 h-5" /> Ingresar al Sistema</>}
            </button>

            <div className="grid grid-cols-3 gap-3 pt-1">
              
              {onRegistrarDescanso && (
                <button 
                  onClick={onRegistrarDescanso}
                  className="p-4 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 transition-all text-left group shadow-sm hover:shadow-md"
                >
                  <div className="w-9 h-9 rounded-lg bg-rose-50 flex items-center justify-center mb-2.5 group-hover:scale-105 transition-transform">
                    <FileText className="w-5 h-5 text-rose-600" />
                  </div>
                  <p className="text-sm font-semibold text-gray-700">Descanso</p>
                  <p className="text-xs text-gray-400 mt-0.5">Medico</p>
                </button>
              )}

              {onRegistrarVacaciones && (
                <button 
                  onClick={onRegistrarVacaciones}
                  className="p-4 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 transition-all text-left group shadow-sm hover:shadow-md"
                >
                  <div className="w-9 h-9 rounded-lg bg-blue-50 flex items-center justify-center mb-2.5 group-hover:scale-105 transition-transform">
                    <Umbrella className="w-5 h-5 text-blue-600" />
                  </div>
                  <p className="text-sm font-semibold text-gray-700">Vacaciones</p>
                  <p className="text-xs text-gray-400 mt-0.5">Registrar</p>
                </button>
              )}

              <button 
                onClick={() => { setMostrarConsulta(true); setBusquedaConsulta(''); setPersonaConsulta(null); }}
                className="p-4 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 transition-all text-left group shadow-sm hover:shadow-md"
              >
                <div className="w-9 h-9 rounded-lg bg-emerald-50 flex items-center justify-center mb-2.5 group-hover:scale-105 transition-transform">
                  <Eye className="w-5 h-5 text-emerald-600" />
                </div>
                <p className="text-sm font-semibold text-gray-700">Consultar</p>
                <p className="text-xs text-gray-400 mt-0.5">Turnos</p>
              </button>
            </div>

            {onAbrirCambiosTurno && (
              <button 
                onClick={onAbrirCambiosTurno}
                className="w-full p-4 rounded-xl border border-emerald-200 bg-white hover:bg-emerald-50 transition-all text-left group shadow-sm hover:shadow-md flex items-center gap-4"
              >
                <div className="w-9 h-9 rounded-lg bg-emerald-50 flex items-center justify-center group-hover:scale-105 transition-transform flex-shrink-0">
                  <ArrowRightLeft className="w-5 h-5 text-emerald-600" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-700">Cambio de Turno</p>
                  <p className="text-xs text-gray-400 mt-0.5">Solicitudes y bandeja de cambios</p>
                </div>
                <ChevronRight className="w-4 h-4 text-gray-300 ml-auto flex-shrink-0" />
              </button>
            )}

            {onAbrirParteDiario && (
              <button 
                onClick={onAbrirParteDiario}
                className="w-full p-4 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 transition-all text-left group shadow-sm hover:shadow-md flex items-center gap-4"
              >
                <div className="w-9 h-9 rounded-lg bg-blue-50 flex items-center justify-center group-hover:scale-105 transition-transform flex-shrink-0">
                  <Calendar className="w-5 h-5 text-blue-600" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-700">Parte Diario</p>
                  <p className="text-xs text-gray-400 mt-0.5">Reporte de servicio del dia</p>
                </div>
                <ChevronRight className="w-4 h-4 text-gray-300 ml-auto flex-shrink-0" />
              </button>
            )}

            <button 
              onClick={() => setMostrarModalClave(true)}
              className="w-full p-4 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 transition-all text-left group shadow-sm hover:shadow-md flex items-center gap-4"
            >
              <div className="w-9 h-9 rounded-lg bg-amber-50 flex items-center justify-center group-hover:scale-105 transition-transform flex-shrink-0">
                <Shield className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <p className="text-sm font-semibold text-gray-700">Acceso Administrador</p>
                <p className="text-xs text-gray-400 mt-0.5">Requiere clave de seguridad</p>
              </div>
              <ChevronRight className="w-4 h-4 text-gray-300 ml-auto flex-shrink-0" />
            </button>
          </div>
        </div>

        <p className="text-center text-xs text-gray-400 mt-5">Sistema de Roles PNP - v.{new Date().getFullYear()}</p>
        
        <button 
          onClick={handleLimpiarCache}
          className="w-full mt-3 py-2 text-xs text-gray-400 hover:text-red-500 transition-colors"
        >
          Problemas al ingresar? Limpiar cache y recargar
        </button>
      </div>

      {mostrarModalClave && (
        <ModalBase
          onClose={() => { setMostrarModalClave(false); setClaveAdmin(''); setClaveError(''); }}
          titulo="Acceso administrador"
          subtitulo="Ingrese la clave de seguridad"
          icono={Key}
          ancho="sm:max-w-sm"
          z="z-[300]"
          pie={(
            <div className="flex gap-2">
              <button type="button" onClick={() => { setMostrarModalClave(false); setClaveAdmin(''); setClaveError(''); }} className={`${claseBotonSecundario} flex-1`}>Cancelar</button>
              <button type="button" onClick={verificarClave} disabled={!claveAdmin} className={`${claseBotonPrimario} flex-1`} style={{ backgroundColor: COLOR_PRIMARIO }}>Verificar</button>
            </div>
          )}
        >
          <form onSubmit={(e) => { e.preventDefault(); verificarClave(); }} className="space-y-3">
            <CampoClave
              ref={claveRef}
              value={claveAdmin}
              onChange={(e) => { setClaveAdmin(e.target.value); setClaveError(''); }}
              placeholder="Clave de acceso"
              autoComplete="off"
              enterKeyHint="go"
              visible={claveMostrada}
              onVisible={setClaveMostrada}
              error={!!claveError}
              className="text-center tracking-widest"
            />
            {claveError && <Aviso>{claveError}</Aviso>}
          </form>
        </ModalBase>
      )}

      {mostrarConsulta && (
        <ModalBase
          onClose={() => { setMostrarConsulta(false); setBusquedaConsulta(''); setPersonaConsulta(null); }}
          titulo={personaConsulta ? personaConsulta.nombre : 'Consulta de turnos'}
          subtitulo={personaConsulta ? `${personaConsulta.grado} · ${personaConsulta.area}` : `${MESES[mesConsulta - 1]} ${anioConsulta}`}
          icono={Calendar}
          ancho="sm:max-w-2xl"
          pantallaCompleta
          z="z-[300]"
          cuerpoClassName="p-0"
          fondoCuerpo="bg-slate-50"
        >
          <div className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur px-4 py-3 border-b border-slate-200 space-y-2">
            <div className="flex gap-2">
              {personaConsulta && (
                <button onClick={() => setPersonaConsulta(null)} className="h-12 sm:h-11 px-3 rounded-xl bg-white border border-slate-200 text-[14px] font-bold text-slate-700 flex items-center gap-1 flex-shrink-0 active:scale-95" aria-label="Volver a la lista">
                  <ChevronRight className="w-4 h-4 rotate-180" /> Lista
                </button>
              )}
              <select
                value={hojaConsultaSeleccionada}
                onChange={(e) => { const h = e.target.value; if (h) cargarTurnosConsulta(configConsultaRef.current, h); }}
                disabled={cargandoConsulta}
                aria-label="Mes a consultar"
                className={`${claseInput} font-bold`}
              >
                {hojasConsulta.length === 0 && <option value="">Mes</option>}
                {hojasConsulta.map(h => <option key={h} value={h}>{etiquetaHoja(h)}</option>)}
              </select>
            </div>
            {!personaConsulta && (
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input type="search" value={busquedaConsulta} onChange={(e) => { setBusquedaConsulta(e.target.value); setPersonaConsulta(null); }}
                  placeholder="Buscar por nombre, grado o DNI"
                  className={`${claseInput} pl-10 pr-10`} />
                {busquedaConsulta && <button onClick={() => { setBusquedaConsulta(''); setPersonaConsulta(null); }} aria-label="Limpiar busqueda" className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 grid place-items-center text-slate-400"><X className="w-4 h-4" /></button>}
              </div>
            )}
          </div>

          <div className="p-4">
            {cargandoConsulta ? (
              <div className="flex flex-col items-center justify-center h-40 gap-3">
                <Loader2 className="w-8 h-8 animate-spin" style={{ color: COLOR_PRIMARIO }} />
                <p className="text-sm text-slate-500">Cargando personal…</p>
              </div>
            ) : errorConsulta ? (
              <div className="flex flex-col items-center justify-center h-40 gap-3 text-center">
                <AlertTriangle className="w-10 h-10 text-red-400" />
                <p className="text-sm font-semibold text-red-600">{errorConsulta}</p>
              </div>
            ) : !personaConsulta ? (
              personalFiltradoConsulta.length > 0 ? (
                <ul className="space-y-2">
                  {personalFiltradoConsulta.map(emp => (
                    <li key={emp.id}>
                      <button onClick={() => setPersonaConsulta(emp)}
                        className="w-full text-left px-3 py-3 rounded-2xl flex items-center gap-3 bg-white border border-slate-200 active:scale-[0.99] hover:border-emerald-300 transition">
                        <span className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-600 grid place-items-center text-[13px] font-extrabold flex-shrink-0">{iniciales(emp.nombre)}</span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-[15px] sm:text-sm font-bold text-slate-900 leading-tight">{emp.nombre}</span>
                          <span className="block text-[13px] sm:text-xs text-slate-500 truncate">{emp.grado} · {emp.area}</span>
                        </span>
                        <ChevronRight className="w-5 h-5 text-slate-300 flex-shrink-0" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="text-center py-12 text-slate-400">
                  <User className="w-12 h-12 mx-auto mb-3 opacity-30" />
                  <p className="text-sm font-semibold">{busquedaConsulta ? 'Sin resultados' : 'Escriba para buscar personal'}</p>
                </div>
              )
            ) : (
              <VistaMiRol
                compacto
                emp={personaConsulta}
                turnosEmp={turnosConsulta[personaConsulta.id] || {}}
                anio={anioConsulta}
                mes={mesConsulta}
              />
            )}
          </div>
        </ModalBase>
      )}
    </div>
  );
};

export default PantallaSeleccion;