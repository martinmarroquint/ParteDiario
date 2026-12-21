// src/components/ocr/TablaRol.jsx
// TABLA DE ROL - DISEÑO LIMPIO
// v3.0 - Sin columna "Area": el traslado de area y el cambio de turno viven
//        en el menu de acciones (⋯) junto al nombre. El area solo se muestra
//        bajo el nombre cuando se ven varias areas a la vez (vista TODAS).

import React, { useState, useRef, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Square, CheckSquare, Clock, MoreHorizontal, ArrowRightLeft } from 'lucide-react';
import { DIAS_SEMANA, TURNO_MAP, MESES } from './constantes';
import { COLOR_EXONERACION, textoExoneracion } from './services/exoneraciones';

const FILAS_POR_PAGINA = 20;

// ============================================================
// TOOLTIP PREMIUM (fondo blanco) — solo aparece si el texto no entra completo
// ============================================================
const TooltipPremium = ({ text, children, className = '' }) => {
  const [show, setShow] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const ref = useRef(null);
  const timeoutRef = useRef(null);

  const handleEnter = () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    // Pequeño delay para evitar flicker al pasar el mouse rápido
    timeoutRef.current = setTimeout(() => {
      if (ref.current) {
        // Solo si el texto esta recortado ("…"): si se ve completo, el
        // tooltip repetiria lo mismo que ya se lee en la celda.
        if (ref.current.scrollWidth <= ref.current.clientWidth) return;
        const r = ref.current.getBoundingClientRect();
        setPos({
          top: r.top - 8,                    // 8px arriba del elemento
          left: r.left + r.width / 2,        // centrado horizontalmente
        });
        setShow(true);
      }
    }, 120);
  };

  const handleLeave = () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    setShow(false);
  };

  // Reposicionar al hacer scroll
  useEffect(() => {
    if (!show) return;
    const onScroll = () => {
      if (ref.current) {
        const r = ref.current.getBoundingClientRect();
        setPos({ top: r.top - 8, left: r.left + r.width / 2 });
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => window.removeEventListener('scroll', onScroll, { capture: true });
  }, [show]);

  return (
    <>
      <span
        ref={ref}
        onMouseEnter={handleEnter}
        onMouseLeave={handleLeave}
        className={className}
      >
        {children}
      </span>
      {show && text && createPortal(
        <div
          className="fixed z-[9999] pointer-events-none"
          style={{
            top: pos.top,
            left: pos.left,
            transform: 'translate(-50%, -100%)',
          }}
        >
          <div className="relative bg-white border border-gray-200 rounded-lg shadow-xl px-3 py-1.5">
            <span className="text-xs font-medium text-gray-800 whitespace-nowrap">
              {text}
            </span>
            {/* Flecha */}
            <div
              className="absolute top-full left-1/2 -translate-x-1/2 w-2 h-2 bg-white border-b border-r border-gray-200 rotate-45"
              style={{ marginTop: '-4px' }}
            />
          </div>
        </div>,
        document.body
      )}
    </>
  );
};

// ============================================================
// MENU DE ACCIONES DE LA FILA (⋯) — trasladar de area / cambio de turno
// Las acciones poco frecuentes viven aqui en vez de ocupar columnas.
// ============================================================
const MenuFila = ({ acciones }) => {
  const [abierto, setAbierto] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const btnRef = useRef(null);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!abierto) return;
    const cerrar = (e) => {
      if (btnRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) return;
      setAbierto(false);
    };
    const esc = (e) => { if (e.key === 'Escape') setAbierto(false); };
    const scroll = () => setAbierto(false);
    document.addEventListener('mousedown', cerrar);
    document.addEventListener('keydown', esc);
    window.addEventListener('scroll', scroll, { passive: true, capture: true });
    return () => {
      document.removeEventListener('mousedown', cerrar);
      document.removeEventListener('keydown', esc);
      window.removeEventListener('scroll', scroll, { capture: true });
    };
  }, [abierto]);

  const alternar = (e) => {
    e.stopPropagation();
    if (!abierto && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setPos({ top: r.bottom + 4, left: r.left });
    }
    setAbierto(v => !v);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={alternar}
        aria-label="Acciones"
        aria-haspopup="menu"
        aria-expanded={abierto}
        className={`print:hidden flex-shrink-0 w-6 h-6 grid place-items-center rounded-md hover:text-gray-700 hover:bg-gray-200/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-300 transition-opacity ${
          abierto ? 'opacity-100 bg-gray-200/70 text-gray-700' : 'text-gray-400 opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
        }`}
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>
      {abierto && createPortal(
        <div
          ref={menuRef}
          role="menu"
          className="fixed bg-white border border-gray-200 rounded-xl shadow-2xl py-1 min-w-[200px]"
          style={{ top: pos.top, left: pos.left, zIndex: 99999 }}
        >
          {acciones.map(({ id, icono: Icono, texto, onClick }) => (
            <button
              key={id}
              type="button"
              role="menuitem"
              onClick={() => { setAbierto(false); onClick(); }}
              className="w-full text-left px-3 py-2 text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2.5 transition-colors"
            >
              <Icono className="w-4 h-4 text-gray-400" />
              {texto}
            </button>
          ))}
        </div>,
        document.body
      )}
    </>
  );
};

const TablaRol = ({
  personalFiltrado, DIAS, turnos, cambiosArea, rolHabilitado, esAdmin,
  seleccionados, onToggleSeleccion, onSeleccionarTodos, onLimpiarSeleccion,
  onTrasladar, onCeldaClick, onCeldaKeyDown, onLimpiarColumna,
  calcularComputo, onCambioTurno, mostrarAreaEnFila = false, trasladados = {},
  mesSeleccionado, anioSeleccionado, areaAsignada, responsable,
  celdasModificadas = new Set(),
  diasExonerados = null,   // Map(emp.id -> Map(dia -> exoneracion)): punto ambar
}) => {
  const [hoveredCell, setHoveredCell] = useState(null);
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });
  const cellRefs = useRef({});

  const updateTooltipPos = useCallback((cellKey) => {
    const el = cellRefs.current[cellKey];
    if (el) {
      const r = el.getBoundingClientRect();
      setTooltipPos({ x: r.left + r.width / 2, y: r.top - 8 });
    }
  }, []);

  const handleCellEnter = useCallback((cellKey) => {
    updateTooltipPos(cellKey);
    setHoveredCell(cellKey);
  }, [updateTooltipPos]);

  const handleCellLeave = useCallback(() => {
    setHoveredCell(null);
  }, []);

  // Re-posicionar tooltip al hacer scroll
  useEffect(() => {
    if (!hoveredCell) return;
    const onScroll = () => updateTooltipPos(hoveredCell);
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => window.removeEventListener('scroll', onScroll, { capture: true });
  }, [hoveredCell, updateTooltipPos]);

  // Calcular filas vacías para completar la tabla en impresión cuando hay más de 15 personas
  const filasVacias = personalFiltrado.length > 15 && personalFiltrado.length < FILAS_POR_PAGINA
    ? FILAS_POR_PAGINA - personalFiltrado.length
    : 0;

  return (
    <div className="p-3 print:p-1">
      <div className="hidden print:block text-center mb-4">
        <h2 className="text-lg font-bold uppercase">HOSPITAL REGIONAL POLICIAL AREQUIPA</h2>
        <h3 className="text-xl font-bold mt-1">ROL DE SERVICIO - {MESES[mesSeleccionado - 1].toUpperCase()} {anioSeleccionado}</h3>
        <p className="text-base mt-2">{areaAsignada} | Responsable: {responsable}</p>
        <p className="text-sm text-gray-500">Impreso: {new Date().toLocaleDateString()} {new Date().toLocaleTimeString()}</p>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-clip print:shadow-none print:border-none">
        <div className="overflow-x-auto relative" style={{ maxHeight: 'calc(100vh - 180px)', maxWidth: '100%' }}>
          <table className="w-max border-collapse text-sm print:text-xs relative">
            <colgroup>
              <col style={{ width: '40px' }} />
              <col style={{ width: '40px' }} />
              <col style={{ width: '80px' }} />
              <col style={{ width: '230px' }} />
              {DIAS.map((_, i) => <col key={i} style={{ width: '38px' }} />)}
              <col style={{ width: '65px' }} />
            </colgroup>

            <thead className="sticky top-0 z-[10]">
              <tr className="bg-gray-50 print:bg-gray-100">
                <th className="sticky left-0 top-0 z-[15] bg-gray-50 print:bg-gray-100 px-2 py-2.5 border-b-2 border-r text-center print:hidden shadow-[2px_2px_5px_-2px_rgba(0,0,0,0.15)]">
                  {rolHabilitado && (
                    <button 
                      onClick={seleccionados.size === personalFiltrado.length ? onLimpiarSeleccion : onSeleccionarTodos} 
                      className="text-gray-400 hover:text-gray-600 transition-colors"
                    >
                      {seleccionados.size === personalFiltrado.length ? 
                        <CheckSquare className="w-4 h-4 text-gray-500" /> : 
                        <Square className="w-4 h-4" />
                      }
                    </button>
                  )}
                </th>
                
                <th className="sticky left-[40px] top-0 z-[15] bg-gray-50 print:bg-gray-100 px-2 py-2.5 border-b-2 border-r text-center text-gray-600 font-bold text-xs shadow-[2px_2px_5px_-2px_rgba(0,0,0,0.15)]">
                  N°
                </th>
                
                <th className="sticky left-[80px] top-0 z-[15] bg-gray-50 print:bg-gray-100 px-2 py-2.5 border-b-2 border-r text-left text-gray-600 font-semibold text-xs shadow-[2px_2px_5px_-2px_rgba(0,0,0,0.15)]">
                  Grado
                </th>
                
                <th className="sticky left-[160px] top-0 z-[15] bg-gray-50 print:bg-gray-100 px-3 py-2.5 border-b-2 border-r text-left text-gray-600 font-semibold text-xs shadow-[4px_2px_8px_-2px_rgba(0,0,0,0.2)]">
                  Apellidos y Nombres
                </th>

                {DIAS.map(dia => {
                  const fecha = new Date(anioSeleccionado, mesSeleccionado - 1, dia);
                  const diaSemana = fecha.getDay();
                  const esFinDeSemana = diaSemana === 0 || diaSemana === 6;
                  const inicialDia = DIAS_SEMANA.find(d => d.id === diaSemana)?.inicial || '';

                  return (
                    <th 
                      key={dia} 
                      onClick={() => onLimpiarColumna(dia)}
                      className="px-0 py-1 border-b-2 w-9 text-center font-semibold cursor-pointer hover:bg-red-50 transition-colors relative z-[5]"
                      style={{ backgroundColor: esFinDeSemana ? '#F8FAFC' : '#FFFFFF' }}
                      title={`Limpiar dia ${dia} - ${DIAS_SEMANA.find(d => d.id === diaSemana)?.nombre || ''}`}
                    >
                      <div className={`text-sm font-bold ${esFinDeSemana ? 'text-gray-500' : 'text-gray-600'}`}>
                        {dia}
                      </div>
                      <div className={`text-[11px] leading-none font-bold ${esFinDeSemana ? 'text-gray-400' : 'text-gray-400'}`}>
                        {inicialDia}
                      </div>
                    </th>
                  );
                })}

                <th className="px-3 py-2.5 border-b-2 text-center text-gray-600 font-semibold text-xs bg-white z-[5]">
                  Horas
                </th>
              </tr>
            </thead>

            <tbody>
              {personalFiltrado.map((emp, idx) => {
                const computo = calcularComputo(emp.id);
                const sel = seleccionados.has(emp.id);
                const rowBg = sel ? '#F9FAFB' : '#FFFFFF';

                return (
                  <tr 
                    key={emp.id} 
                    data-empleado-id={emp.id}
                    className="hover:bg-gray-50 transition-colors relative group"
                    style={{ backgroundColor: rowBg }}
                  >
                    <td 
                      className="sticky left-0 z-[5] px-2 py-1.5 border-r text-center print:hidden shadow-[2px_0_5px_-2px_rgba(0,0,0,0.15)]"
                      style={{ backgroundColor: rowBg }}
                    >
                      {rolHabilitado && (
                        <button 
                          onClick={() => onToggleSeleccion(emp.id)} 
                          className="text-gray-400 hover:text-gray-600 transition-colors"
                        >
                          {sel ? 
                            <CheckSquare className="w-4 h-4 text-gray-400" /> : 
                            <Square className="w-4 h-4" />
                          }
                        </button>
                      )}
                    </td>
                    
                    <td 
                      className="sticky left-[40px] z-[5] px-2 py-1.5 border-r text-center text-gray-400 font-mono text-xs shadow-[2px_0_5px_-2px_rgba(0,0,0,0.15)]"
                      style={{ backgroundColor: rowBg }}
                    >
                      {idx + 1}
                    </td>
                    
                    <td 
                      className="sticky left-[80px] z-[5] px-2 py-1.5 border-r text-gray-600 font-mono font-semibold text-xs shadow-[2px_0_5px_-2px_rgba(0,0,0,0.15)]"
                      style={{ backgroundColor: rowBg }}
                    >
                      {emp.grado}
                    </td>
                    
                    <td
                      className="sticky left-[160px] z-[5] pl-3 pr-1.5 py-1.5 border-r text-xs shadow-[4px_0_8px_-2px_rgba(0,0,0,0.2)]"
                      style={{ backgroundColor: rowBg }}
                    >
                      {(() => {
                        const areaActual = cambiosArea[emp.id] || emp.area;
                        const trasladado = trasladados[emp.id];
                        const acciones = [
                          onTrasladar && { id: 'traslado', icono: ArrowRightLeft, texto: 'Trasladar a otra área…', onClick: () => onTrasladar(emp) },
                          esAdmin && onCambioTurno && { id: 'cambio', icono: Clock, texto: 'Cambio de turno…', onClick: () => onCambioTurno(emp) },
                        ].filter(Boolean);
                        return (
                          <div className="flex items-center gap-1 min-w-0">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1 min-w-0">
                                <TooltipPremium text={emp.nombre} className="block truncate font-semibold text-gray-700">
                                  {emp.nombre}
                                </TooltipPremium>
                                {diasExonerados?.has(emp.id) && (
                                  <span className="flex-shrink-0 px-1 rounded text-[9px] font-bold leading-[14px] bg-amber-50 text-amber-700 border border-amber-200"
                                    title={textoExoneracion([...diasExonerados.get(emp.id).values()][0])}>EXO</span>
                                )}
                              </div>
                              {(mostrarAreaEnFila || trasladado) && (
                                <div className="flex items-center gap-1 min-w-0 leading-tight">
                                  {trasladado ? (
                                    <span
                                      className="inline-flex items-center gap-1 max-w-full px-1.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-semibold truncate"
                                      title={`Trasladado en esta sesión: ${trasladado} → ${areaActual}`}
                                    >
                                      <ArrowRightLeft className="w-2.5 h-2.5 flex-shrink-0" />
                                      <span className="truncate">{areaActual}</span>
                                    </span>
                                  ) : (
                                    <span className="text-[10px] text-gray-400 truncate" title={areaActual || 'Sin área'}>
                                      {areaActual || 'Sin área'}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                            {rolHabilitado && acciones.length > 0 && <MenuFila acciones={acciones} />}
                          </div>
                        );
                      })()}
                    </td>

                    {DIAS.map(dia => {
                      const turno = turnos[emp.id]?.[dia] || '';
                      const t = TURNO_MAP[turno];
                      const fecha = new Date(anioSeleccionado, mesSeleccionado - 1, dia);
                      const esFinDeSemana = fecha.getDay() === 0 || fecha.getDay() === 6;
                      const infoMod = celdasModificadas.get(`${emp.id}-${dia}`);
                      const exo = diasExonerados?.get(emp.id)?.get(dia);

                      return (
                        <td 
                          key={dia} 
                          ref={el => { cellRefs.current[`${emp.id}-${dia}`] = el; }}
                          className="p-0 border-r relative"
                          style={{ 
                            backgroundColor: esFinDeSemana ? '#F8FAFC' : '#FFFFFF', 
                            borderColor: '#E5E7EB'
                          }}
                          onMouseEnter={() => infoMod && handleCellEnter(`${emp.id}-${dia}`)}
                          onMouseLeave={handleCellLeave}
                          onTouchStart={() => infoMod && handleCellEnter(`${emp.id}-${dia}`)}
                          onTouchEnd={handleCellLeave}
                        >
                          {infoMod && (
                            <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 bg-emerald-500 rounded-full shadow-[0_0_3px_rgba(16,185,129,0.6)]" />
                          )}
                          {exo && (
                            <span className="absolute bottom-0.5 left-0.5 w-1.5 h-1.5 rounded-full pointer-events-none z-[1] ring-1 ring-white"
                              style={{ backgroundColor: COLOR_EXONERACION }} aria-hidden="true" />
                          )}
                          <button 
                            data-celda={`${emp.id}-${dia}`}
                            onClick={() => onCeldaClick && onCeldaClick(emp.id, dia)}
                            onKeyDown={(e) => onCeldaKeyDown && onCeldaKeyDown(e, emp.id, dia)}
                            tabIndex={0}
                            disabled={!rolHabilitado}
                            className={`w-9 h-9 text-xs font-bold rounded-lg transition-all outline-none ${
                              rolHabilitado 
                                ? 'hover:scale-110 cursor-pointer focus:ring-2 focus:ring-gray-400' 
                                : 'cursor-default'
                            }`}
                            style={{ 
                              backgroundColor: turno ? t?.color : 'transparent', 
                              color: turno ? t?.texto : '#D1D5DB' 
                            }}
                            title={`${turno ? `${t?.nombre} (${t?.horas}h) - Dia ${dia} | Tecla: ${t?.codigo}` : `Dia ${dia}`}${exo ? `
● ${textoExoneracion(exo)}` : ''}`}
                          >
                            {turno || '-'}
                          </button>
                        </td>
                      );
                    })}

                    <td 
                      className="px-3 py-1.5 border-l text-center" 
                      style={{ backgroundColor: rowBg }}
                    >
                      <span className={`text-sm font-bold ${
                        computo >= 180 ? 'text-gray-700' : 
                        computo > 0 ? 'text-gray-500' : 
                        'text-gray-300'
                      }`}>
                        {computo}h
                      </span>
                    </td>
                  </tr>
                );
              })}
              
              {filasVacias > 0 && Array.from({ length: filasVacias }).map((_, i) => {
                const idx = personalFiltrado.length + i;
                return (
                  <tr key={`empty-${i}`} className="hidden print:table-row">
                    <td className="px-2 py-1.5 border-r text-center" style={{ backgroundColor: '#fff' }} />
                    <td className="px-2 py-1.5 border-r text-center text-gray-300 font-mono text-xs" style={{ backgroundColor: '#fff' }}>{idx + 1}</td>
                    <td className="px-2 py-1.5 border-r" style={{ backgroundColor: '#fff' }} />
                    <td className="px-3 py-1.5 border-r" style={{ backgroundColor: '#fff' }} />
                    {DIAS.map(dia => {
                      const fecha = new Date(anioSeleccionado, mesSeleccionado - 1, dia);
                      const esFinDeSemana = fecha.getDay() === 0 || fecha.getDay() === 6;
                      return (
                        <td key={dia} className="p-0 border-r" style={{ backgroundColor: esFinDeSemana ? '#F8FAFC' : '#FFFFFF', borderColor: '#E5E7EB' }}>
                          <div className="w-9 h-9" />
                        </td>
                      );
                    })}
                    <td className="px-3 py-1.5 border-l text-center" style={{ backgroundColor: '#fff' }} />
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="hidden print:block mt-10">
        <div className="grid grid-cols-3 gap-10 mt-10">
          <div className="text-center">
            <div className="border-b border-black mb-3 h-16"></div>
            <p className="text-sm font-medium">Jefe de Area</p>
          </div>
          <div className="text-center">
            <div className="border-b border-black mb-3 h-16"></div>
            <p className="text-sm font-medium">Jefe de Personal</p>
          </div>
          <div className="text-center">
            <div className="border-b border-black mb-3 h-16"></div>
            <p className="text-sm font-medium">Director</p>
          </div>
        </div>
      </div>
      {/* Tooltip fixed - escapa de cualquier overflow */}
      {hoveredCell && (() => {
        const info = celdasModificadas instanceof Map ? celdasModificadas.get(hoveredCell) : null;
        if (!info) return null;
        return (
          <div
            className="fixed px-3 py-2 bg-gray-900 text-white text-[10px] rounded-lg shadow-xl pointer-events-none z-[9999] whitespace-nowrap border border-gray-700"
            style={{ left: tooltipPos.x, top: tooltipPos.y, transform: 'translate(-50%, -100%)' }}
          >
            <div className="flex items-center gap-1.5 mb-1">
              <span className={`w-1.5 h-1.5 rounded-full ${info.tipo === 'solicitud' ? 'bg-blue-400' : 'bg-emerald-400'}`} />
              <span className="font-semibold">{info.tipo === 'solicitud' ? 'Solicitud' : 'Cambio directo'}</span>
            </div>
            <div className="flex items-center gap-1.5 text-gray-300">
              <span className="line-through opacity-60">{info.turnoAnterior || info.valorAnterior || 'Sin turno'}</span>
              <span className="text-emerald-400 font-bold">→</span>
              <span className="font-medium text-white">{info.turnoNuevo || info.valorNuevo || 'Sin turno'}</span>
            </div>
            <div className="absolute top-full left-1/2 -translate-x-1/2 w-0 h-0 border-l-4 border-r-4 border-t-4 border-transparent border-t-gray-900" />
          </div>
        );
      })()}
    </div>
  );
};

// React.memo evita re-renders cuando las props no cambian
export default React.memo(TablaRol);