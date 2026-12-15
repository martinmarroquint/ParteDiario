// src/components/ocr/BorradorRol.jsx
// Borrador del mes por area: el backend continua el patron de cada persona
// desde los meses anteriores (/roles/borrador) y aqui el jefe revisa antes
// de aplicar. Solo se llenan celdas VACIAS; luego se ajusta a mano.
//
// Confianza medida en dic-2026: alta ~75% de celdas correctas, media ~57%,
// revisar ~43%. Por eso alta y media vienen marcadas y "revisar" no.
import React, { useEffect, useMemo, useState } from 'react';
import { Wand2, AlertCircle, Loader2, Info } from 'lucide-react';
import ModalBase, { claseBotonPrimario, claseBotonSecundario } from '../ui/ModalBase';
import { apiClient } from './services/apiClient';
import { TURNO_MAP, COLOR_PRIMARIO, nombreMesLegible, parseHoja } from './constantes';

const NIVELES = {
  alta: { etiqueta: 'Confianza alta', cls: 'bg-emerald-50 text-emerald-700', marcado: true },
  media: { etiqueta: 'Confianza media', cls: 'bg-sky-50 text-sky-700', marcado: true },
  revisar: { etiqueta: 'Revisar a mano', cls: 'bg-amber-50 text-amber-800', marcado: false },
};
const MODELO = { semanal: 'repite su semana', ciclo: 'continúa su rotación', copia: 'copia el mes anterior' };

/** Tira de dias: color del turno sugerido; gris = ya tenia turno; blanco = sin sugerencia. */
const Tira = ({ sugerencias, dias, ocupados }) => (
  <div className="mt-1.5 flex gap-[2px]" aria-hidden="true">
    {Array.from({ length: dias }, (_, i) => {
      const d = i + 1;
      const c = sugerencias[d];
      const t = c ? TURNO_MAP[c] : null;
      return (
        <span key={d} title={c ? `Día ${d}: ${t?.nombre || c}` : ocupados.has(d) ? `Día ${d}: ya tiene turno` : `Día ${d}`}
          className="h-4 flex-1 rounded-[2px]"
          style={{ backgroundColor: t ? t.color : ocupados.has(d) ? '#E2E8F0' : '#F8FAFC', minWidth: 3 }} />
      );
    })}
  </div>
);

const ModalBorradorRol = ({ isOpen, onClose, hoja, area, turnosActuales = () => ({}), onAplicar }) => {
  const [estado, setEstado] = useState({ cargando: true, error: '', datos: null });
  const [marcados, setMarcados] = useState(new Set());
  const [aplicando, setAplicando] = useState(false);

  useEffect(() => {
    if (!isOpen) return undefined;
    let vivo = true;
    setEstado({ cargando: true, error: '', datos: null });
    apiClient.getBorrador(hoja, area)
      .then((datos) => {
        if (!vivo) return;
        setEstado({ cargando: false, error: '', datos });
        setMarcados(new Set((datos.personas || [])
          .filter(p => NIVELES[p.nivel]?.marcado && Object.keys(p.sugerencias || {}).length)
          .map(p => p.dni || String(p.fila))));
      })
      .catch(e => { if (vivo) setEstado({ cargando: false, error: e.message || 'No se pudo preparar el borrador.', datos: null }); });
    return () => { vivo = false; };
  }, [isOpen, hoja, area]);

  const p = parseHoja(hoja);
  const dias = p ? new Date(p.anio, p.mes, 0).getDate() : 31;
  const personas = useMemo(() => estado.datos?.personas || [], [estado.datos]);
  const conSugerencia = personas.filter(x => Object.keys(x.sugerencias || {}).length);
  const sinSugerencia = personas.filter(x => !Object.keys(x.sugerencias || {}).length);
  const clave = (x) => x.dni || String(x.fila);
  const celdasMarcadas = conSugerencia.filter(x => marcados.has(clave(x)))
    .reduce((n, x) => n + Object.keys(x.sugerencias).length, 0);

  const alternar = (k) => setMarcados(prev => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const marcarNivel = (nivel, valor) => setMarcados(prev => {
    const n = new Set(prev);
    conSugerencia.filter(x => x.nivel === nivel).forEach(x => (valor ? n.add(clave(x)) : n.delete(clave(x))));
    return n;
  });

  const aplicar = async () => {
    setAplicando(true);
    try {
      await onAplicar(conSugerencia.filter(x => marcados.has(clave(x))));
      onClose();
    } finally {
      setAplicando(false);
    }
  };

  if (!isOpen) return null;
  const porNivel = (n) => conSugerencia.filter(x => x.nivel === n);

  return (
    <ModalBase onClose={onClose} bloqueado={aplicando}
      titulo={`Borrador de ${nombreMesLegible(hoja)}`}
      subtitulo={`${area} · desde ${(estado.datos?.desde || []).map(nombreMesLegible).join(' y ') || 'los meses anteriores'}`}
      icono={Wand2} ancho="sm:max-w-3xl" pantallaCompleta z="z-[330]" cuerpoClassName="p-0" fondoCuerpo="bg-slate-50"
      pie={(
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
          <span className="text-[12px] text-slate-500 sm:mr-auto">Solo se llenan celdas vacías. Después puede ajustar cualquier turno.</span>
          <button type="button" onClick={onClose} disabled={aplicando} className={claseBotonSecundario}>Cancelar</button>
          <button type="button" onClick={aplicar} disabled={aplicando || !celdasMarcadas} className={claseBotonPrimario} style={{ backgroundColor: COLOR_PRIMARIO }}>
            {aplicando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
            Aplicar a {marcados.size} {marcados.size === 1 ? 'persona' : 'personas'} ({celdasMarcadas} celdas)
          </button>
        </div>
      )}>
      <div className="p-3 sm:p-5 space-y-3">
        {estado.error && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] font-semibold text-red-700">
            <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" /><span>{estado.error}</span>
          </div>
        )}
        {estado.cargando ? (
          [0, 1, 2, 3].map(i => <div key={i} className="h-[76px] rounded-2xl bg-white border border-slate-200 animate-pulse" />)
        ) : !estado.error && (
          <>
            <div className="flex flex-wrap gap-2">
              {['alta', 'media', 'revisar'].map(n => {
                const lista = porNivel(n);
                if (!lista.length) return null;
                const todos = lista.every(x => marcados.has(clave(x)));
                return (
                  <button key={n} type="button" onClick={() => marcarNivel(n, !todos)}
                    className={`rounded-full px-3 py-1.5 text-[12px] font-bold ${NIVELES[n].cls}`}>
                    {todos ? '✓ ' : ''}{NIVELES[n].etiqueta} · {lista.length}
                  </button>
                );
              })}
            </div>
            {conSugerencia.length === 0 ? (
              <p className="py-10 text-center text-[14px] font-semibold text-slate-500">No hay celdas vacías para sugerir en esta área.</p>
            ) : (
              <ul className="space-y-2">
                {conSugerencia.map(x => {
                  const k = clave(x);
                  const n = Object.keys(x.sugerencias).length;
                  const actuales = turnosActuales(x) || {};
                  const ocupados = new Set(Object.keys(actuales).filter(d => actuales[d]).map(Number));
                  return (
                    <li key={k}>
                      <label className={`block cursor-pointer rounded-2xl border bg-white px-3.5 py-3 transition ${marcados.has(k) ? 'border-slate-300' : 'border-slate-200 opacity-70'}`}>
                        <div className="flex items-start gap-3">
                          <input type="checkbox" checked={marcados.has(k)} onChange={() => alternar(k)} className="mt-1 h-4 w-4 accent-emerald-600" />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="truncate text-[14px] sm:text-[13px] font-bold text-slate-800">{x.grado} {x.nombre}</span>
                              <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${NIVELES[x.nivel]?.cls || 'bg-slate-100 text-slate-600'}`}>
                                {NIVELES[x.nivel]?.etiqueta || x.nivel}{x.confianza != null ? ` · ${Math.round(x.confianza * 100)}%` : ''}
                              </span>
                            </div>
                            <p className="text-[12px] text-slate-500">{n} {n === 1 ? 'celda' : 'celdas'} · {MODELO[x.modelo] || ''}</p>
                            <Tira sugerencias={x.sugerencias} dias={dias} ocupados={ocupados} />
                          </div>
                        </div>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
            {sinSugerencia.length > 0 && (
              <p className="text-[12px] text-slate-500">
                Sin sugerencia: {sinSugerencia.map(x => `${x.nombre} (${x.nivel === 'completo' ? 'ya completo' : 'sin historial'})`).join(', ')}.
              </p>
            )}
            <p className="flex items-start gap-1.5 text-[12px] text-slate-400">
              <Info className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
              La confianza es qué tan bien siguió cada persona su patrón el mes anterior. Es un punto de partida: revise francos y cobertura antes de entregar.
            </p>
          </>
        )}
      </div>
    </ModalBase>
  );
};

export default ModalBorradorRol;
