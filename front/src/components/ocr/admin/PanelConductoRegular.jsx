// src/components/ocr/admin/PanelConductoRegular.jsx
// Arbol de jefaturas por area (solo administrador).
//
// Muestra el conducto regular REAL de cada area (lo calcula el backend con la
// misma logica que arma la cadena de las solicitudes), las inconsistencias
// que lo traban, y permite asignar o quitar jefes. Fuente unica de verdad:
// el cargo y las areas de cada usuario (no hay otra estructura que sincronizar).
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Network, Search, X, AlertTriangle, CheckCircle2, Loader2, Plus, UserMinus, RefreshCw, Crown, Building2, ChevronDown,
} from 'lucide-react';
import apiClient from '../services/apiClient';
import { claseInput, claseBotonPrimario, COLOR_MODAL } from '../../ui/ModalBase';

const NIVELES = [
  { n: 1, label: 'Jefe de Área' },
  { n: 2, label: 'Jefe de Departamento' },
  { n: 3, label: 'Jefe de División' },
];
const ETIQUETA = { 0: 'Compañero', 1: 'Jefe de Área', 2: 'Jefe de Departamento', 3: 'Jefe de División', 7: 'Dirección', 4: 'Administrador' };

const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase().replace(/\s+/g, ' ');

/** Roles nuevos: quita las jefaturas (1-3) y agrega `nivel` si se indica. */
const rolesCon = (roles, nivel = null) => {
  const base = (roles || []).map(Number).filter(r => ![0, 1, 2, 3].includes(r));
  // La marca 8 (rancho) va siempre al final: el primero es el rol.
  const marcas = base.filter(r => r === 8);
  const resto = base.filter(r => r !== 8);
  const out = nivel ? [nivel, ...resto] : resto;
  return [...(out.length ? out : [0]), ...marcas];
};

/** Formulario para asignar un jefe a un area. */
const AsignarJefe = ({ area, usuarios, onAsignar, onCancelar, guardando }) => {
  const [nivel, setNivel] = useState(1);
  const [q, setQ] = useState('');
  const [elegido, setElegido] = useState(null);
  // TODOS los usuarios del sistema (antes: maximo 30 y sin los jefes de otro
  // nivel ni los desactivados). Solo se excluye al administrador y a quien ya
  // tiene ESTE cargo en ESTA area. Los desactivados se ven pero no se eligen.
  const todos = useMemo(() => usuarios
    .filter(u => !u.roles.includes(4))
    .filter(u => !(u.nivel === nivel && u.areas.some(a => norm(a) === norm(area))))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')), [usuarios, nivel, area]);
  const candidatos = useMemo(() => {
    const t = norm(q);
    return t ? todos.filter(u => norm(`${u.nombre} ${u.usuario}`).includes(t)) : todos;
  }, [todos, q]);
  const describir = (u) => {
    if (!u.activo) return 'Usuario desactivado: actívelo en "Personal y accesos" para asignarlo';
    // Direccion solo edita SU area (rol 1 + esa area), y se configura alla: una
    // jefatura dada aqui se perdia al editarlo en "Personal y accesos".
    if (u.roles.includes(7)) return 'Dirección: su área propia se asigna en "Personal y accesos"';
    if (u.nivel) return `${ETIQUETA[u.nivel]} de ${u.areas.join(', ') || 'ninguna área'}${u.nivel !== nivel ? ' · cambiará de cargo' : ''}`;
    return u.roles.includes(7) ? 'Dirección' : 'Sin jefatura';
  };
  return (
    <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 space-y-2.5">
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Cargo">
        {NIVELES.map(x => (
          <button key={x.n} type="button" role="radio" aria-checked={nivel === x.n} onClick={() => { setNivel(x.n); setElegido(null); }}
            className={`h-9 px-3 rounded-lg text-[12px] font-bold border ${nivel === x.n ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-white text-slate-600 border-slate-200'}`}>
            {x.label}
          </button>
        ))}
      </div>
      {elegido ? (
        <div className="flex items-center gap-2 rounded-lg bg-white border border-emerald-300 px-3 py-2">
          <span className="flex-1 min-w-0 text-[13px] font-bold text-slate-800 truncate">{elegido.nombre}</span>
          <button type="button" onClick={() => setElegido(null)} className="text-[12px] font-bold text-emerald-700">Cambiar</button>
        </div>
      ) : (
        <div>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar usuario por nombre o DNI"
              className={`${claseInput} !h-10 pl-9`} autoFocus />
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500">
            {candidatos.length} de {todos.length} usuarios. Solo aparecen personas con usuario en el sistema (deben ingresar para firmar);
            si alguien no está, créele su usuario en "Personal y accesos".
          </p>
          <ul className="mt-1 max-h-72 overflow-y-auto divide-y divide-slate-100 rounded-lg bg-white border border-slate-200">
            {candidatos.map(u => (
              <li key={u.user_id}>
                <button type="button" disabled={!u.activo || u.roles.includes(7)} onClick={() => setElegido(u)}
                  className="w-full px-3 py-2 text-left hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
                  <span className="block text-[13px] font-semibold text-slate-800 truncate">{u.nombre}{u.usuario ? <span className="font-normal text-slate-400"> · {u.usuario}</span> : null}</span>
                  <span className={`block text-[11px] truncate ${u.nivel && u.nivel !== nivel ? 'text-amber-700' : 'text-slate-500'}`}>{describir(u)}</span>
                </button>
              </li>
            ))}
            {!candidatos.length && <li className="px-3 py-3 text-[12px] text-slate-500">Nadie coincide con "{q}". Pruebe con el apellido o el DNI.</li>}
          </ul>
        </div>
      )}
      <div className="flex gap-2 justify-end">
        <button type="button" onClick={onCancelar} className="h-9 px-3 rounded-lg text-[13px] font-bold text-slate-600 hover:bg-white">Cancelar</button>
        <button type="button" disabled={!elegido || guardando} onClick={() => onAsignar(elegido, nivel)}
          className={`${claseBotonPrimario} !h-9 !text-[13px]`} style={{ backgroundColor: COLOR_MODAL }}>
          {guardando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Asignar
        </button>
      </div>
    </div>
  );
};

const TarjetaArea = ({ a, usuariosPorId, direccion, onQuitar, onAsignar, guardando }) => {
  const [abierta, setAbierta] = useState(a.alertas.length > 0);
  const [asignando, setAsignando] = useState(false);
  const conducto = (a.conducto || []).map(p => (p.nivel === 7 ? 'Dirección' : p.nivel === 4 ? 'Administrador' : p.nombre));
  return (
    <section className={`rounded-2xl border bg-white ${a.alertas.length ? 'border-amber-300' : 'border-slate-200'}`}>
      <button type="button" onClick={() => setAbierta(v => !v)} aria-expanded={abierta} className="w-full flex items-center gap-3 px-4 py-3 text-left">
        <Building2 className={`w-5 h-5 flex-shrink-0 ${a.alertas.length ? 'text-amber-600' : 'text-slate-400'}`} />
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-bold text-slate-900 truncate">{a.area}</p>
          <p className="text-[12px] text-slate-500 truncate">{conducto.join(' → ') || 'Sin conducto'}</p>
        </div>
        {a.alertas.length > 0
          ? <span className="flex-shrink-0 rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">{a.alertas.length} {a.alertas.length === 1 ? 'alerta' : 'alertas'}</span>
          : <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />}
        <ChevronDown className={`w-4 h-4 text-slate-300 flex-shrink-0 transition-transform ${abierta ? 'rotate-180' : ''}`} />
      </button>
      {abierta && (
        <div className="border-t border-slate-100 px-4 pb-4 pt-3 space-y-3">
          {a.alertas.length > 0 && (
            <ul className="space-y-1">
              {a.alertas.map((x, i) => (
                <li key={i} className="flex items-start gap-1.5 text-[12px] text-amber-900"><AlertTriangle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />{x.texto}</li>
              ))}
            </ul>
          )}
          <ol className="space-y-2">
            {NIVELES.map(({ n, label }) => (
              <li key={n} className="flex items-start gap-3">
                <span className="w-36 flex-shrink-0 text-[12px] font-bold text-slate-500 pt-1">{label}</span>
                <span className="flex-1 flex flex-wrap gap-1.5">
                  {a.jefes[n].length === 0 && <span className="text-[12px] text-slate-400 pt-1">—</span>}
                  {a.jefes[n].map(j => (
                    <span key={j.user_id} className={`inline-flex items-center gap-1 rounded-lg border pl-2.5 pr-1 py-1 text-[12px] font-semibold ${j.activo ? 'border-slate-200 bg-slate-50 text-slate-800' : 'border-red-200 bg-red-50 text-red-700 line-through'}`}>
                      {j.nombre}
                      <button type="button" disabled={guardando} onClick={() => onQuitar(usuariosPorId.get(j.user_id), a.area)}
                        title={`Quitar a ${j.nombre} de ${a.area}`} aria-label={`Quitar a ${j.nombre} de ${a.area}`}
                        className="w-6 h-6 grid place-items-center rounded-md text-slate-400 hover:bg-red-100 hover:text-red-600 disabled:opacity-40">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                </span>
              </li>
            ))}
            <li className="flex items-start gap-3">
              <span className="w-36 flex-shrink-0 text-[12px] font-bold text-slate-500 pt-0.5">Dirección</span>
              <span className="text-[12px] text-slate-700">{direccion.filter(d => d.activo).map(d => d.nombre).join(', ') || <span className="text-amber-700">Sin asignar</span>} <span className="text-slate-400">(todas las áreas)</span></span>
            </li>
            <li className="flex items-start gap-3">
              <span className="w-36 flex-shrink-0 text-[12px] font-bold text-slate-500">Administrador</span>
              <span className="text-[12px] text-slate-500">{direccion.some(d => d.activo) ? 'No interviene: la aprobación de Dirección aplica el cambio al rol' : 'Aprueba y aplica el cambio al rol (no hay Dirección activa)'}</span>
            </li>
          </ol>
          {asignando ? (
            <AsignarJefe area={a.area} usuarios={[...usuariosPorId.values()]} guardando={guardando}
              onCancelar={() => setAsignando(false)}
              onAsignar={async (u, nivel) => { if (await onAsignar(u, nivel, a.area)) setAsignando(false); }} />
          ) : (
            <button type="button" onClick={() => setAsignando(true)}
              className="h-9 px-3 rounded-lg border border-slate-200 text-[12px] font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5">
              <Plus className="w-4 h-4" /> Asignar jefe a esta área
            </button>
          )}
        </div>
      )}
    </section>
  );
};

const PanelConductoRegular = ({ onCambio = null }) => {
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [q, setQ] = useState('');
  const [soloProblemas, setSoloProblemas] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try {
      setDatos(await apiClient.getConductoRegular());
    } catch (e) {
      setError(e.message || 'No se pudo cargar el conducto regular.');
    } finally {
      setCargando(false);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const usuariosPorId = useMemo(() => new Map((datos?.usuarios || []).map(u => [u.user_id, u])), [datos]);

  const guardar = async (u, cambios, mensaje) => {
    setGuardando(true); setError(''); setAviso('');
    try {
      await apiClient.updateUser(u.user_id, cambios);
      setAviso(mensaje);
      await cargar();
      onCambio?.();
      return true;
    } catch (e) {
      setError(e.message || 'No se pudo guardar el cambio.');
      return false;
    } finally {
      setGuardando(false);
    }
  };

  const quitar = async (u, area) => {
    if (!u) return;
    const restantes = u.areas.filter(a => norm(a) !== norm(area));
    if (restantes.length === 0) {
      if (!window.confirm(`${u.nombre} se queda sin áreas. Se le quitará el cargo de ${ETIQUETA[u.nivel]} (quedará como usuario). ¿Continuar?`)) return;
      await guardar(u, { roles: rolesCon(u.roles), areas: [] }, `${u.nombre} ya no es jefe.`);
      return;
    }
    if (!window.confirm(`¿Quitar a ${u.nombre} de ${area}? Sigue como ${ETIQUETA[u.nivel]} de: ${restantes.join(', ')}.`)) return;
    await guardar(u, { areas: restantes }, `${u.nombre} ya no está en ${area}.`);
  };

  const quitarCargo = async (u) => {
    if (!u || !window.confirm(`¿Quitar el cargo de ${ETIQUETA[u.nivel]} a ${u.nombre}? Quedará como usuario sin áreas a cargo.`)) return;
    await guardar(u, { roles: rolesCon(u.roles), areas: [] }, `Se quitó el cargo a ${u.nombre}.`);
  };

  const asignar = async (u, nivel, area) => {
    // Cada usuario tiene UN nivel de jefatura: si ya era jefe de otro nivel,
    // cambia de cargo y deja sus areas anteriores (se confirma antes).
    if (u.nivel && u.nivel !== nivel && !window.confirm(
      `${u.nombre} es ${ETIQUETA[u.nivel]} de ${u.areas.join(', ') || 'ninguna área'}.\n\n`
      + `Si continúa, pasará a ser ${ETIQUETA[nivel]} de ${area} y dejará de ser ${ETIQUETA[u.nivel]} de sus áreas actuales. ¿Continuar?`)) {
      return false;
    }
    const areas = [...new Set([...(u.nivel === nivel ? u.areas : []), area])];
    return guardar(u, { roles: rolesCon(u.roles, nivel), areas }, `${u.nombre} es ahora ${ETIQUETA[nivel]} de ${area}.`);
  };

  const areas = useMemo(() => {
    const t = norm(q);
    return (datos?.areas || []).filter(a => (!soloProblemas || a.alertas.length) && (!t || norm(a.area).includes(t)));
  }, [datos, q, soloProblemas]);

  const conAlertas = (datos?.areas || []).filter(a => a.alertas.length).length;
  const totalAlertas = conAlertas + (datos?.alertas_generales?.length || 0) + (datos?.alertas_usuarios?.length || 0);

  return (
    <div className="p-4 sm:p-6 space-y-4 bg-slate-50 min-h-full">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-2 text-[16px] font-extrabold text-slate-900"><Network className="w-5 h-5 text-emerald-700" /> Conducto regular por área</h3>
          <p className="text-[13px] text-slate-500">Quién firma las solicitudes de cada área, en orden. Se calcula del cargo y las áreas de cada usuario.</p>
        </div>
        <button type="button" onClick={cargar} disabled={cargando}
          className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-[12px] font-bold text-slate-700 flex items-center gap-1.5 disabled:opacity-50">
          <RefreshCw className={`w-4 h-4 ${cargando ? 'animate-spin' : ''}`} /> Actualizar
        </button>
      </div>

      {aviso && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] font-semibold text-emerald-800">{aviso}</p>}
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-semibold text-red-700">{error}</p>}

      {cargando && !datos ? (
        <div className="space-y-2">{[0, 1, 2, 3].map(i => <div key={i} className="h-16 rounded-2xl bg-white border border-slate-200 animate-pulse" />)}</div>
      ) : datos && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              ['Áreas', datos.areas.length],
              ['Con alertas', conAlertas],
              ['Jefes', datos.usuarios.filter(u => u.nivel).length],
              ['Dirección', datos.direccion.filter(d => d.activo).length],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-white border border-slate-200 px-3 py-2">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{k}</p>
                <p className={`text-[20px] font-extrabold tabular-nums ${k === 'Con alertas' && v ? 'text-amber-700' : 'text-slate-900'}`}>{v}</p>
              </div>
            ))}
          </div>

          {(datos.alertas_generales.length > 0 || datos.alertas_usuarios.length > 0) && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 space-y-1.5">
              <p className="text-[12px] font-bold uppercase tracking-wide text-amber-800">Revisar</p>
              {datos.alertas_generales.map((x, i) => (
                <p key={`g${i}`} className="flex items-start gap-1.5 text-[13px] text-amber-900"><Crown className="w-4 h-4 mt-0.5 flex-shrink-0" />{x.texto} Asígnelo en "Personal y accesos" con el cargo Dirección.</p>
              ))}
              {datos.alertas_usuarios.map((x, i) => (
                <div key={`u${i}`} className="flex items-start gap-2 text-[13px] text-amber-900">
                  <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                  <span className="flex-1">{x.texto}</span>
                  <button type="button" disabled={guardando} onClick={() => quitarCargo(usuariosPorId.get(x.user_id))}
                    className="flex-shrink-0 h-8 px-2.5 rounded-lg bg-white border border-amber-300 text-[12px] font-bold text-amber-800 flex items-center gap-1 disabled:opacity-50">
                    <UserMinus className="w-3.5 h-3.5" /> Quitar cargo
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap gap-2 items-center">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar área" className={`${claseInput} !h-10 pl-9`} />
            </div>
            <label className="flex items-center gap-2 text-[13px] font-semibold text-slate-700">
              <input type="checkbox" checked={soloProblemas} onChange={e => setSoloProblemas(e.target.checked)} className="w-4 h-4 accent-emerald-700" />
              Solo con alertas
            </label>
          </div>

          {totalAlertas === 0 && (
            <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] font-semibold text-emerald-800">
              <CheckCircle2 className="w-4 h-4" /> Sin inconsistencias: todas las áreas tienen un conducto regular claro.
            </p>
          )}

          <div className="space-y-2">
            {areas.map(a => (
              <TarjetaArea key={a.area} a={a} usuariosPorId={usuariosPorId} direccion={datos.direccion}
                onQuitar={quitar} onAsignar={asignar} guardando={guardando} />
            ))}
            {!areas.length && <p className="py-8 text-center text-[13px] text-slate-500">No hay áreas que coincidan.</p>}
          </div>
          <p className="text-[12px] text-slate-400">
            Los cambios de cargo se reflejan también en las solicitudes en curso: los pasos pendientes se actualizan solos con los jefes vigentes.
          </p>
        </>
      )}
    </div>
  );
};

export default PanelConductoRegular;
