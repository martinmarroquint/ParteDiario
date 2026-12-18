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
const ROL_TEXTO = {
  0: 'usuario', 1: 'jefe_area', 2: 'jefe_departamento', 3: 'jefe_division',
  4: 'admin', 5: 'tramite_documentario', 6: 'visualizador',
};

export const normalizarUsuario = (u) => {
  if (!u) return u;
  const roles = (Array.isArray(u.roles) ? u.roles : []).map(Number);
  const efectivos = roles.filter(r => r !== 6 && r !== 7);
  const lector = roles.includes(6) || roles.includes(7);
  const max = efectivos.length ? Math.max(...efectivos) : (lector ? 6 : 0);
  const areas = Array.isArray(u.areas) ? u.areas : (u.area ? [u.area] : []);
  const consulta = Array.isArray(u.areas_consulta) ? u.areas_consulta : [];
  const base = { ...u, roles, areas, areas_consulta: consulta, puedeSolicitar: efectivos.length > 0 && max !== 4 };

  // Direccion decide por todas las areas: siempre ve todas (solo lectura),
  // aunque la cuenta tenga guardada un area de antes.
  if (roles.includes(7) && !efectivos.length) {
    return {
      ...base,
      rol: 'visualizador',
      rol_principal: 6,
      esTramite: false,
      area_propia: u.area_propia || areas[0] || u.area || '',
      areas_propias: u.areas_propias || areas,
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
    esTramite: max === 5,
    area: areas[0] || u.area || '',
  };
};
