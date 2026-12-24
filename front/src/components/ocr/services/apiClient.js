// src/components/ocr/services/apiClient.js
// Cliente API centralizado para FastAPI Backend

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1';

class ApiClient {
  constructor() {
    this.baseUrl = API_BASE_URL;
    this._refreshTimer = null;
    this._setupAutoRefresh();
  }

  // ============================================
  // TOKEN MANAGEMENT
  // ============================================

  getToken() {
    return localStorage.getItem('ocr_auth_token');
  }

  setToken(token) {
    localStorage.setItem('ocr_auth_token', token);
    this._scheduleRefresh(token);
  }

  removeToken() {
    localStorage.removeItem('ocr_auth_token');
    localStorage.removeItem('ocr_user_data');
    if (this._refreshTimer) {
      clearTimeout(this._refreshTimer);
      this._refreshTimer = null;
    }
  }

  // ============================================
  // AUTO-REFRESH TOKEN
  // ============================================

  _setupAutoRefresh() {
    const token = this.getToken();
    if (token) this._scheduleRefresh(token);
  }

  _scheduleRefresh(token) {
    if (this._refreshTimer) clearTimeout(this._refreshTimer);
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      const expiresAt = payload.exp * 1000;
      const now = Date.now();
      const refreshIn = expiresAt - now - 300000; // 5 min before expiry
      if (refreshIn > 0) {
        this._refreshTimer = setTimeout(() => this._silentRefresh(), refreshIn);
      } else if (refreshIn > -60000) {
        this._silentRefresh();
      }
    } catch {
      // Invalid token, ignore
    }
  }

  async _silentRefresh() {
    try {
      const token = this.getToken();
      if (!token) return;
      const result = await this.post('/auth/refresh', { token }, { _skipAuthRedirect: true });
      if (result.token) {
        this.setToken(result.token);
      }
    } catch {
      // Refresh failed, token will expire naturally
    }
  }

  /**
   * true si la sesion sigue siendo valida pese a un 401. El token debe estar
   * vigente (fecha de expiracion) y /users/me debe responder bien tras una
   * breve espera. Las comprobaciones simultaneas comparten una sola consulta.
   */
  _sesionSigueValida() {
    if (this._verificandoSesion) return this._verificandoSesion;
    this._verificandoSesion = (async () => {
      const token = this.getToken();
      if (!token) return false;
      try {
        const payload = JSON.parse(atob(token.split('.')[1]));
        if (!payload.exp || payload.exp * 1000 <= Date.now()) return false;
      } catch {
        return false;
      }
      let rechazos = 0;
      const esperas = [1500, 4000];
      for (const espera of esperas) {
        await this._esperar(espera);
        try {
          const r = await fetch(`${this.baseUrl}/users/me`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (r.ok) return true;
          if (r.status === 401) {
            const det = String((await r.json().catch(() => ({}))).detail || '');
            // Token rechazado por firma/expiracion: definitivo.
            if (/expirado|token inv[aá]lido$/i.test(det)) return false;
            rechazos++;
          }
        } catch { /* red caida: se reintenta */ }
      }
      // Rechazado en todos los intentos (p. ej. cuenta eliminada): salir.
      // Si solo fallo la red o el servidor, NO se saca al usuario con el
      // token vigente (la proxima accion volvera a comprobar).
      return rechazos < esperas.length;
    })().finally(() => {
      setTimeout(() => { this._verificandoSesion = null; }, 10000);
    });
    return this._verificandoSesion;
  }

  getUser() {
    try {
      const data = localStorage.getItem('ocr_user_data');
      return data ? JSON.parse(data) : null;
    } catch {
      return null;
    }
  }

  setUser(user) {
    localStorage.setItem('ocr_user_data', JSON.stringify(user));
  }

  // ============================================
  // HELPERS
  // ============================================

  _isPublicEndpoint(endpoint) {
    return (
      endpoint.includes('/auth/login') ||
      endpoint.includes('/auth/refresh') ||
      endpoint.includes('/auth/validate-admin-key') ||
      endpoint.endsWith('/health')
    );
  }

  _authError(msg = 'No autenticado') {
    const err = new Error(msg);
    err.code = 'NOT_AUTHENTICATED';
    err.isAuthError = true;
    return err;
  }

  // ============================================
  // HTTP METHODS
  // ============================================

  /**
   * FastAPI devuelve `detail` como texto o, en errores de validacion (422),
   * como lista de objetos. Sin esto el usuario veia "[object Object]".
   */
  _mensajeDetalle(detail) {
    if (!detail) return '';
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail)) {
      return detail
        .map((d) => {
          const campo = Array.isArray(d?.loc) ? d.loc.filter((x) => x !== 'body').join('.') : '';
          const msg = d?.msg || '';
          return campo ? `${campo}: ${msg}` : msg;
        })
        .filter(Boolean)
        .join(' | ') || 'Datos invalidos';
    }
    try { return JSON.stringify(detail); } catch { return 'Datos invalidos'; }
  }

  async request(endpoint, options = {}) {
    const url = endpoint.startsWith('http') ? endpoint : `${this.baseUrl}${endpoint}`;
    const token = this.getToken();
    const esPublico = this._isPublicEndpoint(endpoint);

    // Guardia: si es protegido y no hay token, no dispares la peticion.
    // Evita 403 "Not authenticated" cuando el usuario aun no se logueo.
    if (!esPublico && !token) {
      throw this._authError();
    }

    const headers = {
      'Content-Type': 'application/json',
      ...options.headers,
    };

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    // Opciones de control (no se envian a fetch)
    const {
      _timeout = 60000,
      _retries = 0,
      _retryDelays = [3000, 8000],
      ...fetchOptions
    } = options;

    for (let intento = 0; intento <= _retries; intento++) {
      const controller = !options.signal ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), _timeout) : null;

      let response;
      try {
        response = await fetch(url, {
          ...fetchOptions,
          headers,
          signal: options.signal || controller.signal,
        });
      } catch (error) {
        if (timer) clearTimeout(timer);
        const esTransitorio =
          error.name === 'AbortError' ||
          (error.name === 'TypeError' && (error.message.includes('fetch') || error.message === 'Failed to fetch'));
        if (esTransitorio && intento < _retries) {
          await this._esperar(_retryDelays[intento] ?? 5000);
          continue;
        }
        if (esTransitorio) {
          throw new Error('El servidor está iniciando o no responde. Por favor, espere unos segundos e intente nuevamente.');
        }
        throw error;
      }
      if (timer) clearTimeout(timer);

      // 401: solo se cierra la sesion si el token de verdad no sirve.
      // "Error al validar usuario" (backend anterior) significa que Google
      // Sheets no respondio: es temporal y NO debe sacar al usuario.
      if (response.status === 401) {
        const detalle = String((await response.clone().json().catch(() => ({}))).detail || '');
        if (/error al validar usuario/i.test(detalle)) {
          if (intento < _retries) { await this._esperar(_retryDelays[intento] ?? 5000); continue; }
          throw new Error('El servidor no pudo validar la sesión en este momento. Intente de nuevo en unos segundos.');
        }
        // Login / refresh: un 401 es "usuario o contrasena incorrectos". Antes
        // se trataba como sesion vencida y la pagina se RECARGABA sin mostrar
        // el mensaje (parecia que el login no hacia nada).
        if (esPublico) {
          const err = new Error(this._mensajeDetalle(detalle) || 'Usuario o contraseña incorrectos.');
          err.status = 401;
          throw err;
        }
        // Antes de sacar al usuario se CONFIRMA que la sesion no sirve: un
        // 401 suelto (falla momentanea del servidor) cerraba la sesion de
        // gente que seguia trabajando.
        if (!options._skipAuthRedirect && !(await this._sesionSigueValida())) {
          this.removeToken();
          window.location.href = '/';
          throw new Error('Sesión expirada. Por favor, inicie sesión nuevamente.');
        }
        if (!options._skipAuthRedirect) {
          throw new Error('El servidor no pudo validar la sesión en este momento. Intente de nuevo en unos segundos.');
        }
        throw new Error('Sesión expirada. Por favor, inicie sesión nuevamente.');
      }

      // Handle 403 - Forbidden (distingue "no autenticado" de "sin permisos")
      if (response.status === 403) {
        const errorData = await response.json().catch(() => ({}));
        const detailRaw = errorData.detail || '';
        const detail = detailRaw.toLowerCase();

        const esNoAutenticado =
          detail.includes('not authenticated') ||
          detail.includes('no autenticado') ||
          detail.includes('not authorized') ||
          detail.includes('token');

        if (esNoAutenticado) {
          throw this._authError(detailRaw || 'No autenticado');
        }

        const err403 = new Error(detailRaw || 'No tiene permisos para realizar esta acción.');
        err403.status = 403;
        throw err403;
      }

      // Handle other errors (con reintento automatico en errores transitorios)
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const mensaje = this._mensajeDetalle(errorData.detail) || `Error HTTP: ${response.status}`;
        if ([429, 502, 503, 504].includes(response.status) && intento < _retries) {
          await this._esperar(_retryDelays[intento] ?? 5000);
          continue;
        }
        const errHttp = new Error(response.status === 429
          ? 'Demasiados intentos en poco tiempo. Espere un momento y vuelva a intentar.'
          : mensaje);
        errHttp.status = response.status;
        throw errHttp;
      }

      if (response.status === 204) {
        return null;
      }

      return await response.json();
    }

    throw new Error('Error de conexión con el servidor.');
  }

  async _esperar(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async get(endpoint, params = {}, extraOptions = {}) {
    const queryString = new URLSearchParams(params).toString();
    const url = queryString ? `${endpoint}?${queryString}` : endpoint;
    return this.request(url, { method: 'GET', ...extraOptions });
  }

  async post(endpoint, data = {}, extraOptions = {}) {
    return this.request(endpoint, {
      method: 'POST',
      body: JSON.stringify(data),
      ...extraOptions,
    });
  }

  async put(endpoint, data = {}, extraOptions = {}) {
    return this.request(endpoint, {
      method: 'PUT',
      body: JSON.stringify(data),
      ...extraOptions,
    });
  }

  async patch(endpoint, data = {}) {
    return this.request(endpoint, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async delete(endpoint) {
    return this.request(endpoint, { method: 'DELETE' });
  }

  // ============================================
  // AUTH ENDPOINTS
  // ============================================

  async login(usuario, password) {
    const result = await this.post('/auth/login', { usuario, password }, {
      _timeout: 90000,
      _retries: 2,
      _retryDelays: [3000, 8000],
    });
    if (result.token) {
      this.setToken(result.token);
      this.setUser(result.user);
    }
    return result;
  }

  async logout() {
    try {
      await this.post('/auth/logout', {}, { _skipAuthRedirect: true });
    } catch {
      // Token may be expired after password change — that's OK
    } finally {
      this.removeToken();
    }
  }

  async refreshToken() {
    const token = this.getToken();
    if (!token) throw new Error('No hay token para refrescar');
    const result = await this.post('/auth/refresh', { token });
    if (result.token) {
      this.setToken(result.token);
    }
    return result;
  }

  async changePassword(currentPassword, newPassword) {
    return this.post('/auth/change-password', {
      current_password: currentPassword,
      new_password: newPassword,
    });
  }

  async validateAdminKey(clave) {
    return this.post('/auth/validate-admin-key', { clave });
  }

  // ============================================
  // USER ENDPOINTS
  // ============================================

  async getUsers(params = {}) {
    return this.get('/users', params);
  }

  async getMe() {
    return this.get('/users/me');
  }

  async getUserById(id) {
    return this.get(`/users/${id}`);
  }

  async createUser(data) {
    return this.post('/users', data);
  }

  async updateUser(id, data) {
    return this.put(`/users/${id}`, data);
  }

  async deleteUser(id) {
    return this.delete(`/users/${id}`);
  }

  async toggleUser(id) {
    return this.patch(`/users/${id}/toggle`);
  }

  async resetUserPassword(id, password) {
    return this.post(`/users/${id}/reset-password`, password ? { password } : {});
  }

  // ============================================
  // ROLES ENDPOINTS
  // ============================================

  async getRoles(mes, anio, area) {
    return this.get('/roles', { mes, anio, area });
  }

  async saveRoles(data) {
    return this.post('/roles', data);
  }

  async updateCelda(data) {
    return this.put('/roles/celda', data);
  }

  async syncRoles(data) {
    return this.post('/roles/sync', data);
  }

  async finalizarRol(data) {
    return this.post('/roles/finalizar', data);
  }

  async desfinalizarRol(data) {
    return this.post('/roles/desfinalizar', data);
  }

  // ============================================
  // SOLICITUDES ENDPOINTS
  // ============================================

  async getSolicitudes(params = {}) {
    return this.get('/solicitudes', params);
  }

  async getSolicitud(id) {
    return this.get(`/solicitudes/${id}`);
  }

  async crearSolicitud(data) {
    // Es seguro reintentar: la solicitud lleva `id_cliente` y el backend no
    // la duplica. 95 s: Cloudflare corta a los 100 s.
    return this.post('/solicitudes', data, { _timeout: 95000, _retries: 1 });
  }

  async aprobarSolicitud(id, data = {}) {
    return this.put(`/solicitudes/${id}/approve`, data);
  }

  async rechazarSolicitud(id, data = {}) {
    return this.put(`/solicitudes/${id}/reject`, data);
  }

  async getBandejaSolicitudes() {
    return this.get('/solicitudes/bandeja');
  }

  async getRevisadasSolicitudes() {
    return this.get('/solicitudes/revisadas');
  }

  /** Arbol de jefaturas por area e inconsistencias (administrador). */
  async getConductoRegular() {
    return this.get('/solicitudes/conducto-regular');
  }

  /** Verifica las firmas electronicas de una solicitud (sello, contenido, cadena). */
  async getVerificacionFirmas(id) {
    return this.get(`/solicitudes/${id}/verificar`);
  }

  /** Todas las solicitudes registradas, solo lectura (administrador). */
  async getTodasSolicitudes() {
    return this.get('/solicitudes/todas');
  }

  /** Metricas del anio para el panel del administrador. */
  async getMetricas(anio) {
    return this.get('/metricas', { anio });
  }

  /** Auditoria del sistema (solo administrador). */
  async getAuditoria(limite = 5000) {
    return this.get('/auditoria', { limite });
  }

  // Encargados temporales de jefes (solo administrador)
  async getSuplencias() {
    return this.get('/solicitudes/suplencias/lista');
  }

  async crearSuplencia(data) {
    return this.post('/solicitudes/suplencias', data);
  }

  async finalizarSuplencia(id) {
    return this.put(`/solicitudes/suplencias/${id}/finalizar`, {});
  }

  async getEstadisticasSolicitudes() {
    return this.get('/solicitudes/estadisticas');
  }

  async cancelarSolicitud(id, data = {}) {
    return this.put(`/solicitudes/${id}/cancel`, data);
  }

  // ============================================
  // DESCANSOS ENDPOINTS
  // ============================================

  async getDescansos(params = {}) {
    return this.get('/descansos', params);
  }

  async getMisDescansos(params = {}) {
    return this.get('/descansos/mis', params);
  }

  async registrarDescanso(data) {
    return this.post('/descansos', data);
  }

  /** Descanso medico del personal del ROL: marca el rol y deja constancia. */
  async registrarDescansoRol(data) {
    return this.post('/descansos/rol', data, { _timeout: 95000 });
  }

  async eliminarDescanso(id) {
    return this.delete(`/descansos/${id}`);
  }

  // ============================================
  // VACACIONES ENDPOINTS
  // ============================================

  async getVacaciones(params = {}) {
    return this.get('/vacaciones', params);
  }

  /** Saldo anual (30 dias; VACACIONES + PCV). Cada rol recibe solo lo que puede ver. */
  async getSaldoVacaciones(anio) {
    return this.get('/vacaciones/saldo', { anio });
  }

  /** Borrador del rol de un mes para un area (no escribe; solo sugiere celdas vacias). */
  async getBorrador(hoja, area) {
    return this.get('/roles/borrador', { hoja, area });
  }

  /** Cambios de turno del anio por persona: solicitudes + oficios (jefes y admin). */
  async getReporteCambios(anio) {
    return this.get('/solicitudes/reporte-cambios', { anio });
  }

  // ============================================
  // EXONERACIONES DE ESFUERZO FISICO (indicador; no cambia el rol)
  // ============================================

  async getExoneraciones(anio) {
    return this.get('/exoneraciones', anio ? { anio } : {});
  }

  async crearExoneracion(data) {
    return this.post('/exoneraciones', data);
  }

  /** Medicos ordenados por descansos medicos y exoneraciones otorgados en el anio. */
  async getRankingMedicos(anio) {
    return this.get('/exoneraciones/ranking-medicos', { anio });
  }

  async anularExoneracion(id) {
    return this.put(`/exoneraciones/${encodeURIComponent(id)}/anular`, {});
  }

  /** Descansos medicos del anio por persona (solo jefes y administrador). */
  async getReporteDescansos(anio) {
    return this.get('/descansos/reporte-anual', { anio });
  }

  async getMisVacaciones(params = {}) {
    return this.get('/vacaciones/mis', params);
  }

  async registrarVacacion(data) {
    return this.post('/vacaciones', data);
  }

  async eliminarVacacion(id) {
    return this.delete(`/vacaciones/${id}`);
  }

  // ============================================
  // AREAS ENDPOINTS
  // ============================================

  async getAreas() {
    return this.get('/areas');
  }

  async isAreaLocked(codigo, mes, anio) {
    return this.get(`/areas/${codigo}/bloqueado`, { mes, anio });
  }

  async lockArea(id, data) {
    return this.post(`/areas/${id}/lock`, data);
  }

  async unlockArea(id) {
    return this.post(`/areas/${id}/unlock`);
  }

  // ============================================
  // ESTRUCTURA JERÁRQUICA ENDPOINTS
  // ============================================

  async getEstructura(userId) {
    return this.get(`/estructura-jerarquica/${userId}`);
  }

  async updateEstructura(userId, data) {
    return this.put(`/estructura-jerarquica/${userId}`, data);
  }

  // ============================================
  // SHEETS PROXY — read Google Sheets via backend (no API key exposure)
  // ============================================

  async readSheet(sheetName, range) {
    const params = {};
    if (range) params.range = range;
    // encodeURIComponent: las pestanas desde 2027 llevan espacio ("ENERO 2027").
    return this.get(`/sheets/${encodeURIComponent(sheetName)}`, params, { _retries: 1, _retryDelays: [1000], _timeout: 30000 });
  }

  /** Token liviano: cambia cuando alguien escribe en el rol (refresco en tiempo real). */
  async getEstadoCambios(hoja = '', desde = '', esperar = 0, signal = undefined) {
    const params = {};
    if (hoja) params.hoja = hoja;
    // Long-poll: el backend retiene la respuesta hasta que haya un cambio.
    if (desde && esperar > 0) { params.desde = desde; params.esperar = esperar; }
    return this.get('/sheets/estado-cambios', params, {
      _skipAuthRedirect: true,
      _timeout: (esperar > 0 ? esperar * 1000 : 0) + 10000,
      ...(signal ? { signal } : {}),
    });
  }

  // ============================================
  // PADRON DE PERSONAL (solo admin)
  // ============================================

  async getPadron() { return this.get('/personal', {}, { _timeout: 30000 }); }
  async inicializarPadron(hoja_origen) { return this.post('/personal/inicializar', { hoja_origen }, { _timeout: 60000 }); }
  async altaPersonal(persona, desde = '') { return this.post('/personal', { persona, desde }, { _timeout: 60000 }); }
  async editarPersonal(clave, persona, desde = '') { return this.put('/personal', { clave, persona, desde }, { _timeout: 60000 }); }
  async bajaPersonal(clave, desde = '') { return this.post('/personal/baja', { clave, desde }, { _timeout: 60000 }); }
  async reactivarPersonal(clave, area, desde = '') { return this.post('/personal/reactivar', { clave, area, desde }, { _timeout: 60000 }); }
  async estadoAnio(anio) { return this.get(`/personal/anio/${anio}`, {}, { _timeout: 30000 }); }
  async generarMes(mes, anio, plantilla = '') { return this.post('/personal/generar-mes', { mes, anio, plantilla }, { _timeout: 90000 }); }

  async getSheetMetadata(sheetName) {
    return this.get(`/sheets/metadata/${sheetName}`, {}, { _retries: 2, _retryDelays: [800, 2000], _timeout: 20000 });
  }

  // ============================================
  // HEALTH CHECK
  // ============================================

  async healthCheck() {
    const rootUrl = this.baseUrl.replace(/\/api\/v1\/?$/, '');
    return this.request(`${rootUrl}/health`, { method: 'GET', _skipAuthRedirect: true, _timeout: 10000 });
  }

  // ============================================
  // HEARTBEAT — report user is active
  // ============================================

  async sendHeartbeat(area = '', hoja = '', vista = '') {
    return this.post('/auth/heartbeat', { area, hoja, vista }, { _skipAuthRedirect: true });
  }

  async getActiveUsers() {
    return this.get('/auth/active-users');
  }
}

export const apiClient = new ApiClient();
export default apiClient;