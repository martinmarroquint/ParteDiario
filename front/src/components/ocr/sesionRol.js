/**
 * Rol con el que la app muestra la sesion.
 *
 * Potestad "ver otras areas (solo lectura)": se guarda como el rol 6 junto al
 * rol de la persona. Ya no es un rol aparte:
 *  - jefes: sus areas de consulta van en `areas_consulta` (sin rol 6).
 *  - usuario base / tramite + rol 6: entran a la vista de lectura (como el
 *    antiguo visualizador) sobre `areas_consulta` (vacio = todas las areas),
 *    pero conservan "Mi rol" y pueden pedir cambios de turno.
 *  - solo rol 6 (visualizador antiguo): igual que siempre, sus areas en `areas`.
 * Direccion (7) ve como lector y no cuenta para el rol principal.
 */
// Potestad "ver la lista del rancho": se guarda como el codigo 8 junto al rol
// de la persona (como el 6). No cuenta para el rol principal.
export const ROL_RANCHO = 8;
// Admin siempre la tiene; el resto solo con la marca 8.
export const puedeVerRancho = (u) => {
  const roles = (u?.roles || []).map(Number);
  return roles.includes(ROL_RANCHO) || roles.includes(4);
};

const ROL_TEXTO = {
  0: 'usuario', 1: 'jefe_area', 2: 'jefe_departamento', 3: 'jefe_division',
  4: 'admin', 5: 'tramite_documentario', 6: 'visualizador',
};

// Rol de una cuenta segun TODOS sus codigos, sin depender del orden en que la
// hoja los guarde ("8,0", "2,7"...). Mismo orden de prioridad que la sesion.
export const rolDeRoles = (lista) => {
  const roles = (lista || []).map(Number);
  if (roles.includes(4)) return 'admin';
  if (roles.includes(7)) return 'direccion';
  const jefe = Math.max(0, ...roles.filter(r => r >= 1 && r <= 3));
  if (jefe) return ROL_TEXTO[jefe];
  if (roles.includes(5)) return 'tramite_documentario';
  if (roles.includes(6) && !roles.includes(0)) return 'visualizador';
  return 'usuario';
};

// Direccion sin cargo operativo (mismo criterio que es_solo_direccion del
// backend): solo visualiza y firma; no registra descansos medicos.
export const esSoloDireccion = (u) => {
  const roles = (u?.roles || []).map(Number);
  return roles.includes(7) && !roles.some(r => r >= 0 && r <= 5);
};

// Direccion en "modo gestion": jefe de su propia area (edita solo esa).
export const vistaGestionDireccion = (u) => {
  if (!u?.esDireccion || !u.area_direccion) return u;
  const jefe = (u.roles || []).filter(r => r >= 1 && r <= 3);
  return {
    ...u,
    rol: 'jefe_area',
    rol_principal: jefe.length ? Math.max(...jefe) : 1,
    areas: [u.area_direccion],
    areas_consulta: [],
    area: u.area_direccion,
    puedeSolicitar: true,
  };
};

export const normalizarUsuario = (u) => {
  if (!u) return u;
  const roles = (Array.isArray(u.roles) ? u.roles : []).map(Number);
  const efectivos = roles.filter(r => r !== 6 && r !== 7 && r !== ROL_RANCHO);
  const lector = roles.includes(6) || roles.includes(7);
  // Un cargo de mando (jefe/admin) gana sobre Tramite (5): si no, un jefe que
  // tambien es de Tramite no veria su bandeja y trabaria la cadena.
  const mando = efectivos.filter(r => r >= 1 && r <= 4);
  const max = mando.length ? Math.max(...mando) : (efectivos.length ? Math.max(...efectivos) : (lector ? 6 : 0));
  const areas = Array.isArray(u.areas) ? u.areas : (u.area ? [u.area] : []);
  const consulta = Array.isArray(u.areas_consulta) ? u.areas_consulta : [];
  const base = { ...u, roles, areas, areas_consulta: consulta, puedeSolicitar: efectivos.length > 0 && max !== 4 };

  // Direccion ve todas las areas (solo lectura) y firma. Si ademas tiene el
  // cargo de jefe de SU area (rol 1 + esa area), edita el rol de esa area
  // cambiando a "modo gestion" (ver vistaGestionDireccion).
  if (roles.includes(7) && efectivos.every(r => r >= 1 && r <= 3)) {
    const propias = u.areas_propias || areas;
    return {
      ...base,
      rol: 'visualizador',
      rol_principal: 6,
      esTramite: false,
      esDireccion: true,
      area_direccion: efectivos.length ? (u.area_direccion || propias[0] || '') : '',
      area_propia: u.area_propia || propias[0] || u.area || '',
      areas_propias: propias,
      areas: [],
      areas_consulta: [],
      area: '',
      puedeSolicitar: false,
    };
  }

  // Potestad de lectura sobre un rol base: vista de lector con escritura propia.
  if (roles.includes(6) && efectivos.length && efectivos.every(r => r === 0 || r === 5)) {
    return {
      ...base,
      rol: 'visualizador',
      rol_principal: 6,
      esTramite: efectivos.includes(5),
      area_propia: u.area_propia || areas[0] || u.area || '',
      areas_propias: u.areas_propias || areas,   // las suyas (Mesa de Partes, etc.)
      areas: consulta,            // lo que puede ver (vacio = todas)
      area: consulta[0] || '',
      puedeSolicitar: true,
    };
  }
  return {
    ...base,
    rol: ROL_TEXTO[max] || 'usuario',
    rol_principal: max,
    esTramite: efectivos.includes(5),
    area: areas[0] || u.area || '',
  };
};
