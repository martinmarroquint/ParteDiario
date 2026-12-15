// Google Apps Script - Sistema de Roles PNP
// VERSION 14.2 - LOTE DE CELDAS VERIFICADO POR DNI (+ 14.1 padron, hojas por anio, firma UTF-8)
//
// NOVEDADES 14.0:
// - Hoja PERSONAL (padron unico): altas, bajas y traslados se hacen UNA vez y
//   se aplican a la hoja del mes actual y a las siguientes.
// - generarMes: crea "ENERO 2027"... copiando una pestana modelo (colores,
//   formulas, validaciones) y cargando el personal activo del padron.
// - Pestanas por anio: hasta 2026 "NOVIEMBRE"; desde 2027 "ENERO 2027".
// - obtenerHeartbeat tambien por POST; CAMBIOS registra la pestana (col J).
// - doGet ya no expone la lista de usuarios ni las pestanas.
// 
// CORRECCIONES APLICADAS:
// 1. Todos los doPost retornan directamente la respuesta sin redirección
// 2. Se eliminó el uso de ContentService con mode: 'no-cors' problemático
// 3. Se agregó manejo de CORS y headers apropiados
// 4. Todas las respuestas son JSON válido con status 200
// 5. Se agregó logging para debugging
//
// DEPLOYMENT:
// 1. Copiar este codigo en Google Apps Script (asociado al Sheet)
// 2. Desplegar como Web App
// 3. Configurar: Execute as: "Me" | Who has access: "Anyone"
// 4. Copiar la URL del web app

// ============================================
// CONFIGURACION
// ============================================
const CONFIG = {
  // HMAC secret — must match APPSCRIPT_HMAC_SECRET in backend .env
  // Set this in Google Apps Script: Project Settings > Script Properties
  // Key: HMAC_SECRET, Value: [same value as backend APPSCRIPT_HMAC_SECRET]
  HMAC_SECRET: PropertiesService.getScriptProperties().getProperty('HMAC_SECRET') || '',
  
  SHEET_NAMES: {
    USUARIOS: 'USUARIOS_OCR',
    AREAS: 'AREAS_OCR',
    RECUPERACION: 'RECUPERACION',
    SOLICITUDES: 'SOLICITUDES_CAMBIOS',
    CAMBIOS: 'CAMBIOS',
    ESTADOS: 'ESTADOS',
    DESCANSOS: 'DESCANSOS_MEDICOS',
    VACACIONES: 'VACACIONES',
    CELDA_MODIFICADA: 'CELDA_MODIFICADA'
  },
  MESES: ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO',
    'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE']
};

// ============================================
// HMAC VERIFICATION — Only backend can call this
// ============================================
function verifyHMAC(data) {
  // If no secret configured, skip verification (migration period)
  if (!CONFIG.HMAC_SECRET) return true;
  
  const signature = data._signature;
  if (!signature) return false;
  
  // Remove _signature before verifying
  const payload = Object.assign({}, data);
  delete payload._signature;
  
  // Compute HMAC of the payload (must match backend: sorted keys, no spaces)
  // UTF-8 EXPLICITO: el backend firma los bytes UTF-8. Sin este parametro la
  // firma podia fallar solo cuando el texto tenia tildes o Ñ ("MAÑANA").
  const bodyStr = sortedStringify(payload);
  const expected = Utilities.computeHmacSha256Signature(bodyStr, CONFIG.HMAC_SECRET, Utilities.Charset.UTF_8)
    .map(b => ('0' + (b & 0xFF).toString(16)).slice(-2)).join('');

  if (signature !== expected) {
    console.warn('Firma invalida para accion=' + payload.accion);
    return false;
  }
  return true;
}

// JSON.stringify with sorted keys (matches Python json.dumps(sort_keys=True))
function sortedStringify(obj) {
  const keys = Object.keys(obj).sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + JSON.stringify(obj[k])).join(',') + '}';
}

// ============================================
// MANEJADOR PRINCIPAL - POST (CORREGIDO)
// ============================================
function doPost(e) {
  console.log('📥 doPost llamado:', new Date().toISOString());

  try {
    let data = {};

    // --- PARSEO DE DATOS ---
    if (e && e.postData && e.postData.contents) {
      try {
        data = JSON.parse(e.postData.contents);
        console.log('📦 Datos parseados JSON:', Object.keys(data));
      } catch (jsonError) {
        try {
          const decoded = decodeURIComponent(e.postData.contents);
          if (decoded.startsWith('datos=')) {
            data = JSON.parse(decoded.substring(6));
            console.log('📦 Datos parseados URL encoded');
          }
        } catch (urlError) {
          console.log('⚠️ Error parseando JSON/URL:', urlError.toString());
        }
      }
    }

    // HMAC VERIFICATION — reject unauthorized calls
    if (!verifyHMAC(data)) {
      console.warn('🚫 HMAC verification failed — rejecting request');
      return crearRespuesta({ success: false, error: 'Firma de seguridad invalida' });
    }
    
    // Remove _signature from data after verification
    delete data._signature;

    // Si no se pudo parsear como JSON, intentar con parámetros
    if (!data.accion && e && e.parameter) {
      data.accion = e.parameter.accion;
      data.hoja = e.parameter.hoja;
      data.fila = e.parameter.fila;
      data.columna = e.parameter.columna;
      data.valor = e.parameter.valor;
      data.origen = e.parameter.origen;
      data.area = e.parameter.area;
      data.responsable = e.parameter.responsable;

      if (e.parameter.valores) {
        try { data.valores = JSON.parse(e.parameter.valores); } catch (ex) { data.valores = [e.parameter.valores]; }
      }
      if (e.parameter.filas) {
        try { data.filas = JSON.parse(e.parameter.filas); } catch (ex) { data.filas = []; }
      }
      if (e.parameter.datos) {
        try { data.datos = JSON.parse(e.parameter.datos); } catch (ex) { data.datos = {}; }
      }
      if (e.parameter.celdas) {
        try { data.celdas = JSON.parse(e.parameter.celdas); } catch (ex) { data.celdas = []; }
      }
      console.log('📦 Datos parseados desde parámetros:', data.accion);
    }

    console.log('🎯 Accion:', data.accion || 'NINGUNA');

    if (!data.accion) {
      return crearRespuesta({ success: false, error: 'No se recibio accion' });
    }

    const nombreHoja = data.hoja || 'AGOSTO';
    let resultado;

    // --- SWITCH DE ACCIONES ---
    switch (data.accion) {
      // ========== ESCRITURA DE CELDAS ==========
      case 'guardarCelda':
        resultado = guardarCelda(data, nombreHoja);
        break;
      case 'guardarLote':
        resultado = guardarLoteTurnos(data, nombreHoja);
        break;
      case 'guardarIndividual':
        resultado = guardarIndividual(data, nombreHoja);
        break;
      case 'guardarLoteCeldas':
        resultado = guardarLoteCeldas(data, nombreHoja);
        break;

      // ========== PADRON DE PERSONAL / MESES ==========
      case 'padronInicializar':
        resultado = padronInicializar(data);
        break;
      case 'padronGuardar':
        resultado = padronGuardar(data);
        break;
      case 'padronBaja':
        resultado = padronBaja(data);
        break;
      case 'padronReactivar':
        resultado = padronReactivar(data);
        break;
      case 'generarMes':
        resultado = generarMes(data);
        break;
      case 'obtenerHeartbeat':
        resultado = obtenerHeartbeat(data);
        break;

      // ========== ACCIONES GENERICAS (para FastAPI) ==========
      case 'appendRow':
        resultado = appendRowAction(data);
        break;
      case 'updateCell':
        resultado = updateCellAction(data);
        break;
      case 'updateRange':
        resultado = updateRangeAction(data);
        break;
      case 'deleteRow':
        resultado = deleteRowAction(data);
        break;
      case 'crearHojaSiNoExiste':
        resultado = crearHojaSiNoExisteAction(data);
        break;

      // ========== GESTION DE USUARIOS ==========
      case 'admin_crearUsuario':
        resultado = adminCrearUsuario(data);
        break;
      case 'admin_actualizarUsuario':
        resultado = adminActualizarUsuario(data);
        break;
      case 'admin_resetearPassword':
        resultado = adminResetearPassword(data);
        break;
      case 'admin_toggleActivo':
        resultado = adminToggleActivo(data);
        break;
      case 'admin_obtenerUsuarios':
        resultado = adminObtenerUsuarios(data);
        break;
      case 'admin_obtenerAreas':
        resultado = adminObtenerAreas(data);
        break;

      // ========== USUARIO ==========
      case 'cambiarPassword':
        resultado = cambiarPasswordAction(data);
        break;

      // ========== DESCANSOS MEDICOS ==========
      case 'registrarDescansoMedico':
        resultado = registrarDescansoMedico(data);
        break;

      // ========== VACACIONES ==========
      case 'registrarVacaciones':
        resultado = registrarVacaciones(data);
        break;

      // ========== ESTADOS (BLOQUEOS) ==========
      case 'marcarFinalizado':
        resultado = marcarFinalizado(data);
        break;
      case 'desmarcarFinalizado':
        resultado = desmarcarFinalizado(data);
        break;
      case 'marcarLoteFinalizado':
        resultado = marcarLoteFinalizado(data);
        break;
      case 'desmarcarLoteFinalizado':
        resultado = desmarcarLoteFinalizado(data);
        break;

      // ========== CONFIGURACION ==========
      case 'guardarConfigGlobal':
        resultado = guardarConfiguracionGlobal(data);
        break;
      case 'inicializarEstructura':
        resultado = inicializarEstructura(data);
        break;

      // ========== SOLICITUDES DE CAMBIO ==========
      case 'registrarSolicitudCambio':
        resultado = registrarSolicitudCambio(data);
        break;
      case 'actualizarSolicitudCambio':
        resultado = actualizarSolicitudCambio(data);
        break;

      // ========== CELDAS MODIFICADAS (persistencia) ==========
      case 'registrarCeldaModificada':
        resultado = registrarCeldaModificada(data);
        break;
      case 'cargarCeldasModificadas':
        resultado = cargarCeldasModificadas(data);
        break;
      case 'limpiarCeldasModificadas':
        resultado = limpiarCeldasModificadas(data);
        break;

      // ========== PING / HEALTH CHECK ==========
      case 'ping':
        resultado = { success: true, status: 'ok', timestamp: new Date().toISOString(), version: '14.4', firma: CONFIG.HMAC_SECRET ? 'activa' : 'inactiva' };
        break;

      default:
        resultado = { success: false, error: 'Accion no reconocida: ' + data.accion };
    }

    // --- ACTUALIZAR HEARTBEAT (detectar cambios en tiempo real) ---
    // Solo para ACCIONES DE ESCRITURA (no para lecturas ni ping)
    const writeActions = [
      'guardarCelda', 'guardarLote', 'guardarIndividual', 'guardarLoteCeldas',
      'appendRow', 'updateCell', 'updateRange', 'deleteRow',
      'admin_crearUsuario', 'admin_actualizarUsuario', 'admin_resetearPassword', 'admin_toggleActivo',
      'cambiarPassword', 'registrarDescansoMedico', 'registrarVacaciones',
      'marcarFinalizado', 'desmarcarFinalizado', 'marcarLoteFinalizado', 'desmarcarLoteFinalizado',
      'guardarConfigGlobal', 'inicializarEstructura',
      'registrarSolicitudCambio', 'actualizarSolicitudCambio',
      'registrarCeldaModificada', 'limpiarCeldasModificadas',
      'padronInicializar', 'padronGuardar', 'padronBaja', 'padronReactivar', 'generarMes'
    ];
    if (writeActions.includes(data.accion)) {
      actualizarHeartbeat();
    }

    // --- RETORNAR RESPUESTA ---
    return crearRespuesta(resultado);

  } catch (error) {
    console.error('❌ Error en doPost:', error.toString());
    console.error('Stack:', error.stack);
    return crearRespuesta({ success: false, error: 'Error del servidor: ' + error.toString() });
  }
}

// ============================================
// MANEJADOR GET (CORREGIDO)
// ============================================
function doGet(e) {
  console.log('📥 doGet llamado:', new Date().toISOString());

  try {
    var data = {};

    if (e && e.parameter) {
      data.accion = e.parameter.accion;
      data.hoja = e.parameter.hoja;
      data.fila = e.parameter.fila;
      data.dia = e.parameter.dia;
    }

    // Solo permitir acciones de lectura en GET
    switch (data.accion) {
      case 'cargarCeldasModificadas':
        return crearRespuesta(cargarCeldasModificadas(data));
      case 'obtenerEstado':
        return crearRespuesta(obtenerEstado(data));
      case 'obtenerHeartbeat':
        return crearRespuesta(obtenerHeartbeat(data));
      case 'ping':
        return crearRespuesta({ success: true, status: 'ok', timestamp: new Date().toISOString(), version: '14.4' });
      default:
        return crearRespuesta({
          success: true,
          status: 'activo',
          timestamp: new Date().toISOString(),
          version: '14.4'
        });
    }
  } catch (error) {
    console.error('❌ Error en doGet:', error.toString());
    return crearRespuesta({ success: false, error: error.toString() });
  }
}

// ============================================
// MANEJADOR OPTIONS (CORS)
// ============================================
function doOptions(e) {
  var output = ContentService.createTextOutput('');
  output.setMimeType(ContentService.MimeType.TEXT);
  return output;
}

// ============================================
// FUNCIÓN PARA CREAR RESPUESTA (CORREGIDA)
// ============================================
function crearRespuesta(obj) {
  // Convertir a JSON
  var json = JSON.stringify(obj);

  // Crear TextOutput con el JSON
  var output = ContentService.createTextOutput(json);
  output.setMimeType(ContentService.MimeType.JSON);

  // IMPORTANTE: No usar redirección, solo devolver el JSON
  // ContentService por defecto devuelve 200 OK con el contenido

  return output;
}

// ============================================
// FUNCIÓN OBTENER ESTADO (para GET)
// ============================================
function obtenerEstado(data) {
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('ESTADOS');
    if (!sheet) return { success: false, error: 'Hoja ESTADOS no encontrada' };

    var datos = sheet.getDataRange().getValues();
    var resultados = [];

    for (var i = 1; i < datos.length; i++) {
      var mes = String(datos[i][0] || '').trim();
      var area = String(datos[i][1] || '').trim();
      var estado = String(datos[i][2] || '').trim();

      if (mes && area) {
        resultados.push({ mes: mes, area: area, estado: estado });
      }
    }

    return { success: true, estados: resultados };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

// ============================================
// ACCIONES GENERICAS (para FastAPI)
// ============================================

function appendRowAction(data) {
  try {
    var sheetName = data.hoja;
    var valores = data.valores;
    if (!sheetName || !valores || !Array.isArray(valores)) {
      return { success: false, error: 'hoja y valores requeridos' };
    }
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
    if (!sheet) return { success: false, error: 'Hoja no encontrada: ' + sheetName };
    sheet.appendRow(valores);
    return { success: true, message: 'Fila agregada a ' + sheetName };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

// Crea la hoja (con su cabecera) si no existe. Idempotente.
// data = { hoja: 'SOLICITUDES', header: ['id', 'solicitante_id', ...] }
function crearHojaSiNoExisteAction(data) {
  try {
    var sheetName = String(data.hoja || '').trim();
    if (!sheetName) return { success: false, error: 'hoja requerida' };
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(sheetName);
    if (sheet) return { success: true, creada: false, hoja: sheetName };

    sheet = ss.insertSheet(sheetName);
    var header = data.header;
    if (typeof header === 'string') {
      try { header = JSON.parse(header); } catch (e) { header = [header]; }
    }
    if (header && Array.isArray(header) && header.length) {
      sheet.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
    return { success: true, creada: true, hoja: sheetName };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

function updateCellAction(data) {
  try {
    var sheetName = data.hoja;
    var celda = data.celda;
    var valor = data.valor;
    if (!sheetName || !celda) {
      return { success: false, error: 'hoja y celda requeridos' };
    }
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
    if (!sheet) return { success: false, error: 'Hoja no encontrada: ' + sheetName };
    sheet.getRange(celda).setValue(valor || '');
    return { success: true, celda: celda, valor: valor };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

function updateRangeAction(data) {
  try {
    var sheetName = data.hoja;
    var rango = data.rango;
    var valores = data.valores;
    if (!sheetName || !rango || !valores) {
      return { success: false, error: 'hoja, rango y valores requeridos' };
    }
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
    if (!sheet) return { success: false, error: 'Hoja no encontrada: ' + sheetName };
    sheet.getRange(rango).setValues(valores);
    return { success: true, rango: rango };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

function deleteRowAction(data) {
  try {
    var sheetName = data.hoja;
    var fila = parseInt(data.fila);
    if (!sheetName || !fila || fila < 1) {
      return { success: false, error: 'hoja y fila validos requeridos' };
    }
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
    if (!sheet) return { success: false, error: 'Hoja no encontrada: ' + sheetName };
    sheet.deleteRow(fila);
    return { success: true, fila: fila };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

// ============================================
// GESTION DE USUARIOS
// ============================================

function adminCrearUsuario(data) {
  try {
    var datos = data.datos || data;
    var nombre = String(datos.nombre || '').trim();
    var usuario = String(datos.usuario || '').trim();
    var password = String(datos.password || '').trim();
    var email = String(datos.email || '').trim();
    var rol = String(datos.rol || '0').trim();
    var areas = datos.areas || [];
    var activo = datos.activo !== false;

    if (!nombre || !usuario || !password) {
      return { success: false, error: 'Nombre, usuario y password requeridos' };
    }

    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONFIG.SHEET_NAMES.USUARIOS);
    if (!sheet) return { success: false, error: 'Hoja USUARIOS_OCR no encontrada' };

    // Verificar si el usuario ya existe
    var dataSheet = sheet.getDataRange().getValues();
    for (var i = 1; i < dataSheet.length; i++) {
      if (dataSheet[i][3] === usuario) {
        return { success: false, error: 'El usuario ya existe' };
      }
    }

    // Generar ID unico
    var maxId = 0;
    for (var i = 1; i < dataSheet.length; i++) {
      var v = Number(dataSheet[i][0]);
      if (!isNaN(v) && v > maxId) maxId = v;
    }
    var userId = maxId + 1;

    // Generar salt y hash (SHA-256 compatible con FastAPI)
    var salt = Utilities.getUuid();
    var hash = Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      password + salt,
      Utilities.Charset.UTF_8
    );
    var hashHex = hash.map(function(b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');

    sheet.appendRow([
      userId,
      nombre,
      email || '',
      usuario,
      hashHex,
      salt,
      rol,
      JSON.stringify(Array.isArray(areas) ? areas : []),
      new Date().toISOString(),
      '',
      0,
      '',
      activo ? 'TRUE' : 'FALSE',
      'TRUE'
    ]);

    return { success: true, message: 'Usuario creado', userId: userId };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

function adminActualizarUsuario(data) {
  try {
    var datos = data.datos || data;
    var id = datos.id || datos.usuario;
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONFIG.SHEET_NAMES.USUARIOS);
    if (!sheet) return { success: false, error: 'Hoja USUARIOS_OCR no encontrada' };

    var dataSheet = sheet.getDataRange().getValues();
    var idx = -1;
    for (var i = 1; i < dataSheet.length; i++) {
      if (String(dataSheet[i][0]) === String(id) || String(dataSheet[i][3]) === String(id)) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return { success: false, error: 'Usuario no encontrado' };

    if (datos.nombre) sheet.getRange(idx + 1, 2).setValue(datos.nombre);
    if (datos.email !== undefined) sheet.getRange(idx + 1, 3).setValue(datos.email);
    if (datos.rol !== undefined) sheet.getRange(idx + 1, 7).setValue(datos.rol);
    if (datos.areas !== undefined) sheet.getRange(idx + 1, 8).setValue(JSON.stringify(datos.areas));
    if (datos.activo !== undefined) sheet.getRange(idx + 1, 13).setValue(datos.activo ? 'TRUE' : 'FALSE');

    return { success: true, message: 'Usuario actualizado' };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

function adminResetearPassword(data) {
  try {
    var datos = data.datos || data;
    var usuario_id = datos.usuario_id || datos.usuario;
    var password = String(datos.password || '').trim();

    if (!usuario_id) return { success: false, error: 'ID de usuario requerido' };
    if (!password || password.length < 6) return { success: false, error: 'Password minimo 6 caracteres' };

    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONFIG.SHEET_NAMES.USUARIOS);
    if (!sheet) return { success: false, error: 'Hoja USUARIOS_OCR no encontrada' };

    var dataSheet = sheet.getDataRange().getValues();
    var idx = -1;
    for (var i = 1; i < dataSheet.length; i++) {
      if (String(dataSheet[i][0]) === String(usuario_id) || String(dataSheet[i][3]) === String(usuario_id)) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return { success: false, error: 'Usuario no encontrado' };

    var newSalt = Utilities.getUuid();
    var hash = Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      password + newSalt,
      Utilities.Charset.UTF_8
    );
    var hashHex = hash.map(function(b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');

    sheet.getRange(idx + 1, 5).setValue(hashHex);
    sheet.getRange(idx + 1, 6).setValue(newSalt);
    sheet.getRange(idx + 1, 14).setValue('FALSE');

    return { success: true, message: 'Password restablecido' };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

function adminToggleActivo(data) {
  try {
    var datos = data.datos || data;
    var usuario_id = datos.usuario_id || datos.usuario;
    var activo = datos.activo;

    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONFIG.SHEET_NAMES.USUARIOS);
    if (!sheet) return { success: false, error: 'Hoja USUARIOS_OCR no encontrada' };

    var dataSheet = sheet.getDataRange().getValues();
    var idx = -1;
    for (var i = 1; i < dataSheet.length; i++) {
      if (String(dataSheet[i][0]) === String(usuario_id) || String(dataSheet[i][3]) === String(usuario_id)) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return { success: false, error: 'Usuario no encontrado' };

    sheet.getRange(idx + 1, 13).setValue(activo ? 'TRUE' : 'FALSE');
    return { success: true, message: 'Estado actualizado' };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

function adminObtenerUsuarios(data) {
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONFIG.SHEET_NAMES.USUARIOS);
    if (!sheet) return { success: true, usuarios: [] };

    var dataSheet = sheet.getDataRange().getValues();
    var usuarios = [];
    for (var i = 1; i < dataSheet.length; i++) {
      var row = dataSheet[i];
      usuarios.push({
        id: row[0],
        nombre: row[1],
        email: row[2],
        usuario: row[3],
        rol: row[6],
        areas: JSON.parse(row[7] || '[]'),
        activo: row[12] === 'TRUE',
        requiere_cambio: row[13] === 'TRUE',
        ultimo_acceso: row[9]
      });
    }
    return { success: true, usuarios: usuarios };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

function adminObtenerAreas(data) {
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONFIG.SHEET_NAMES.AREAS);
    if (!sheet) return { success: true, areas: [] };

    var dataSheet = sheet.getDataRange().getValues();
    var areas = [];
    for (var i = 1; i < dataSheet.length; i++) {
      if (dataSheet[i][5] !== 'FALSE') {
        areas.push({
          id: dataSheet[i][0],
          nombre: dataSheet[i][1],
          codigo: dataSheet[i][2] || '',
          tipo: dataSheet[i][3] || 'area',
          padre_id: dataSheet[i][4] || ''
        });
      }
    }
    return { success: true, areas: areas };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

function cambiarPasswordAction(data) {
  try {
    var usuario_id = data.usuario_id;
    var password_actual = String(data.password_actual || '').trim();
    var password_nueva = String(data.password_nueva || '').trim();

    if (!usuario_id || !password_actual || !password_nueva) {
      return { success: false, error: 'usuario_id, password_actual y password_nueva requeridos' };
    }
    if (password_nueva.length < 6) {
      return { success: false, error: 'La nueva password debe tener al menos 6 caracteres' };
    }

    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONFIG.SHEET_NAMES.USUARIOS);
    if (!sheet) return { success: false, error: 'Hoja USUARIOS_OCR no encontrada' };

    var dataSheet = sheet.getDataRange().getValues();
    var idx = -1;
    for (var i = 1; i < dataSheet.length; i++) {
      if (String(dataSheet[i][0]) === String(usuario_id)) { idx = i; break; }
    }
    if (idx === -1) return { success: false, error: 'Usuario no encontrado' };

    // Verificar password actual
    var storedHash = String(dataSheet[idx][4]);
    var storedSalt = String(dataSheet[idx][5]);
    var checkHash = Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      password_actual + storedSalt,
      Utilities.Charset.UTF_8
    );
    var checkHex = checkHash.map(function(b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');

    if (checkHex !== storedHash) {
      return { success: false, error: 'Password actual incorrecta' };
    }

    // Generar nueva password
    var newSalt = Utilities.getUuid();
    var newHash = Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      password_nueva + newSalt,
      Utilities.Charset.UTF_8
    );
    var newHex = newHash.map(function(b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');

    sheet.getRange(idx + 1, 5).setValue(newHex);
    sheet.getRange(idx + 1, 6).setValue(newSalt);
    sheet.getRange(idx + 1, 14).setValue('FALSE');

    return { success: true, message: 'Password actualizada correctamente' };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

// ============================================
// CELDAS - HOJA DEL MES
// ============================================

function registrarEnCambios(datos) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var logSheet = ss.getSheetByName('CAMBIOS');

    if (!logSheet) {
      logSheet = ss.insertSheet('CAMBIOS');
      logSheet.getRange('A1:I1').setValues([
        ['FECHA', 'HORA', 'RESPONSABLE', 'TRABAJADOR', 'DIA',
          'TURNO_ANTERIOR', 'TURNO_NUEVO', 'TIPO', 'AREA'
        ]
      ]);
      logSheet.getRange('A1:I1').setFontWeight('bold').setBackground('#1E3A5F').setFontColor('#FFFFFF');
      logSheet.setFrozenRows(1);
    }

    if (String(logSheet.getRange('J1').getValue() || '') !== 'HOJA') {
      logSheet.getRange('J1').setValue('HOJA').setFontWeight('bold').setBackground('#1E3A5F').setFontColor('#FFFFFF');
    }
    // v14.4: DNI, documento (N° de oficio) y motivo para el reporte anual de
    // cambios por persona.
    if (String(logSheet.getRange('K1').getValue() || '') !== 'DNI') {
      logSheet.getRange('K1:M1').setValues([['DNI', 'DOCUMENTO', 'MOTIVO']])
        .setFontWeight('bold').setBackground('#1E3A5F').setFontColor('#FFFFFF');
    }

    logSheet.appendRow([
      datos.fecha || new Date(),
      datos.hora || new Date().toTimeString().split(' ')[0],
      datos.responsable || 'ADMIN',
      datos.trabajador || '',
      datos.dia || '',
      datos.turnoAnterior || '',
      datos.turnoNuevo || '',
      datos.tipo || 'CAMBIO_OFICIAL',
      datos.area || '',
      datos.hoja || '',
      datos.dni || '',
      datos.documento || '',
      datos.motivo || ''
    ]);
  } catch (error) {
    console.error('Error al registrar en CAMBIOS:', error.toString());
  }
}

function guardarCelda(data, nombreHoja) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(nombreHoja);
    if (!sheet) throw new Error('Hoja no encontrada: ' + nombreHoja);

    var fila = parseInt(data.fila);
    var columna = data.columna || 'F';
    var valorNuevo = String(data.valor || '');
    if (!fila || fila < 2) throw new Error('Numero de fila invalido: ' + fila);

    var celda = columna + fila;
    var grado = String(sheet.getRange('B' + fila).getValue() || '').trim();
    var nombre = String(sheet.getRange('C' + fila).getValue() || '').trim();
    var area = String(sheet.getRange('D' + fila).getValue() || data.area || '').trim();
    var valorActual = String(sheet.getRange(celda).getValue() || '');

    if (valorActual !== valorNuevo) {
      sheet.getRange(celda).setValue(valorNuevo);

      if (data.origen === 'modalCambioTurno' || data.origen === 'solicitudAprobada' || data.origen === 'cambioPorOficio') {
        var ahora = new Date();
        var numDia = columnaAIndice(columna) - 4;
        registrarEnCambios({
          fecha: new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate()),
          hora: ahora.toTimeString().split(' ')[0],
          responsable: data.responsable || 'ADMIN',
          trabajador: grado + ' ' + nombre,
          dia: numDia,
          turnoAnterior: valorActual || 'SIN ASIGNAR',
          turnoNuevo: valorNuevo || 'SIN ASIGNAR',
          tipo: data.origen === 'solicitudAprobada' ? 'SOLICITUD_APROBADA'
            : data.origen === 'cambioPorOficio' ? 'CAMBIO_POR_OFICIO' : 'CAMBIO_MANUAL_MODAL',
          area: area,
          hoja: nombreHoja,
          dni: String(data.dni || sheet.getRange('A' + fila).getValue() || '').trim(),
          documento: String(data.documento || '').trim(),
          motivo: String(data.motivo || '').trim()
        });
      }
    }

    return { success: true, celda: celda, valor: valorNuevo, anterior: valorActual, cambiado: valorActual !== valorNuevo };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

function guardarLoteTurnos(data, nombreHoja) {
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nombreHoja);
    if (!sheet) throw new Error('Hoja no encontrada: ' + nombreHoja);

    var filas = data.filas;
    if (typeof filas === 'string') { try { filas = JSON.parse(filas); } catch (e) { throw new Error('No se pudo parsear filas'); } }
    if (!filas || !Array.isArray(filas) || filas.length === 0) return { success: false, error: 'No se recibieron filas' };

    var filasActualizadas = 0;
    var errores = [];
    filas.forEach(function(filaData) {
      try {
        var numFila = parseInt(filaData.fila);
        if (!numFila || numFila < 2) return;
        if (filaData.area) sheet.getRange('D' + numFila).setValue(filaData.area);
        if (filaData.valores && Array.isArray(filaData.valores)) {
          var valoresLimpios = filaData.valores.map(function(v) { return (v === undefined || v === null || v === false) ? '' : String(v).trim(); });
          sheet.getRange(numFila, 6, 1, valoresLimpios.length).setValues([valoresLimpios]);
          filasActualizadas++;
        }
      } catch (errorFila) { errores.push({ fila: filaData.fila, error: errorFila.toString() }); }
    });

    return { success: true, filasProcesadas: filasActualizadas, totalFilas: filas.length, errores: errores };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

function guardarIndividual(data, nombreHoja) {
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nombreHoja);
    if (!sheet) throw new Error('Hoja no encontrada: ' + nombreHoja);

    var fila = parseInt(data.fila);
    var colInicio = data.colInicio || 'F';
    var valores = data.valores;
    if (typeof valores === 'string') { try { valores = JSON.parse(valores); } catch (e) { valores = [valores]; } }
    if (!Array.isArray(valores)) valores = [valores];

    var valoresLimpios = valores.map(function(v) { return (v === undefined || v === null || v === false) ? '' : String(v); });
    if (valoresLimpios.length === 1) {
      sheet.getRange(colInicio + fila).setValue(valoresLimpios[0]);
    } else {
      var colFin = columnaFin(colInicio, valoresLimpios.length);
      sheet.getRange(colInicio + fila + ':' + colFin + fila).setValues([valoresLimpios]);
    }
    return { success: true, celda: colInicio + fila };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

function guardarLoteCeldas(data, nombreHoja) {
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nombreHoja);
    if (!sheet) throw new Error('Hoja no encontrada: ' + nombreHoja);

    var celdas = data.celdas || [];
    if (!Array.isArray(celdas) || celdas.length === 0) return { success: false, error: 'No se recibieron celdas' };

    // Verificacion por DNI (opcional, v14.2): si el panel manda el DNI de la
    // fila y esa fila ya no es de esa persona (se insertaron/movieron filas
    // despues de que el panel cargo), se busca su fila real. Si no aparece, la
    // celda NO se escribe y se informa en `noUbicadas`: nunca se escribe el
    // turno de una persona en la fila de otra.
    var dnis = null;
    var necesitaDni = celdas.some(function(c) { return c && String(c.dni || '').trim(); });
    if (necesitaDni) {
      var ultima = sheet.getLastRow();
      dnis = ultima >= 1
        ? sheet.getRange(1, 1, ultima, 1).getValues().map(function(r) { return String(r[0] || '').trim(); })
        : [];
    }

    var actualizadas = 0;
    var noUbicadas = [];
    celdas.forEach(function(celdaData) {
      var fila = parseInt(celdaData.fila);
      var columna = celdaData.columna;
      if (!fila || fila < 2 || !columna) return;
      var dni = String(celdaData.dni || '').trim();
      if (dni && dnis) {
        if (dnis[fila - 1] !== dni) {
          var real = dnis.indexOf(dni);
          if (real < 1) { noUbicadas.push({ fila: fila, columna: columna, dni: dni }); return; }
          fila = real + 1;
        }
      }
      sheet.getRange(columna + fila).setValue(String(celdaData.valor || ''));
      actualizadas++;
    });
    return { success: true, actualizadas: actualizadas, noUbicadas: noUbicadas, version: '14.4' };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

// ============================================
// DESCANSOS MEDICOS
// ============================================

function registrarDescansoMedico(data) {
  try {
    var datos = data.datos || data;
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('DESCANSOS_MEDICOS');
    if (!sheet) {
      sheet = SpreadsheetApp.getActiveSpreadsheet().insertSheet('DESCANSOS_MEDICOS');
      sheet.getRange('A1:P1').setValues([
        [
          'FECHA_REGISTRO', 'PERSONAL_NOMBRE', 'PERSONAL_GRADO', 'PERSONAL_DNI',
          'PERSONAL_AREA', 'MEDICO_NOMBRE', 'MEDICO_ESPECIALIDAD',
          'FECHA_INICIO', 'FECHA_FIN', 'DIAS_DESCANSO', 'DIAGNOSTICO',
          'OBSERVACIONES', 'HOJA_ROL', 'FILA_ROL', 'DIAS_MARCADOS', 'REGISTRADO_POR'
        ]
      ]);
      sheet.getRange('A1:P1').setFontWeight('bold').setBackground('#059669').setFontColor('#FFFFFF');
      sheet.setFrozenRows(1);
    }

    sheet.appendRow([
      datos.fecha_registro || new Date().toISOString(),
      datos.personal_nombre || '', datos.personal_grado || '',
      datos.personal_dni || '', datos.area || datos.personal_area || '',
      datos.medico_nombre || '', datos.medico_especialidad || '',
      datos.fecha_inicio || '', datos.fecha_fin || '',
      datos.dias_descanso || 0, datos.diagnostico || '',
      datos.observaciones || '', datos.hoja_rol || '',
      datos.fila_rol || '', datos.dias_marcados || '',
      datos.registrado_por || 'Sistema PNP'
    ]);
    return { success: true, mensaje: 'Descanso medico registrado' };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

// ============================================
// VACACIONES
// ============================================

function registrarVacaciones(data) {
  try {
    var datos = data.datos || data;
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('VACACIONES');
    if (!sheet) {
      sheet = SpreadsheetApp.getActiveSpreadsheet().insertSheet('VACACIONES');
      sheet.getRange('A1:K1').setValues([
        [
          'FECHA_REGISTRO', 'PERSONAL_NOMBRE', 'PERSONAL_GRADO', 'PERSONAL_DNI',
          'PERSONAL_AREA', 'FECHA_INICIO', 'FECHA_FIN', 'DIAS_VACACIONES',
          'OBSERVACIONES', 'HOJA_ROL', 'REGISTRADO_POR'
        ]
      ]);
      sheet.getRange('A1:K1').setFontWeight('bold').setBackground('#2563EB').setFontColor('#FFFFFF');
      sheet.setFrozenRows(1);
    }

    sheet.appendRow([
      datos.fecha_registro || new Date().toISOString(),
      datos.personal_nombre || '', datos.personal_grado || '',
      datos.personal_dni || '', datos.personal_area || '',
      datos.fecha_inicio || '', datos.fecha_fin || '',
      datos.dias_vacaciones || 0, datos.observaciones || '',
      datos.hoja_rol || '', datos.registrado_por || 'Sistema PNP'
    ]);
    return { success: true, mensaje: 'Vacaciones registradas' };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

// ============================================
// CONFIGURACION
// ============================================

function guardarConfiguracionGlobal(data) {
  try {
    var hojaConfig = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('CONFIG');
    if (!hojaConfig) {
      hojaConfig = SpreadsheetApp.getActiveSpreadsheet().insertSheet('CONFIG');
      hojaConfig.getRange('A1:E1').setValues([['hojaActiva', 'mes', 'anio', 'actualizadoPor', 'timestamp']]);
    }
    var v = data.valores || data;
    hojaConfig.getRange('A2:E2').setValues([
      [
        v.hojaActiva || 'AGOSTO', v.mes || new Date().getMonth() + 1,
        v.anio || new Date().getFullYear(), v.actualizadoPor || 'Sistema',
        v.timestamp || new Date().toISOString()
      ]
    ]);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

// ============================================
// HEARTBEAT - Deteccion de cambios en tiempo real
// ============================================
// Se escribe en CONFIG!F2 cada vez que alguien modifica datos.
// El frontend lee esta celda cada 30s. Si cambió → refresca datos.

function actualizarHeartbeat() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName('CONFIG');
    if (!sheet) {
      sheet = ss.insertSheet('CONFIG');
      sheet.getRange('A1:F1').setValues([['hojaActiva', 'mes', 'anio', 'actualizadoPor', 'timestamp', 'heartbeat']]);
    }
    // Escribir timestamp actual en F2
    sheet.getRange('F2').setValue(new Date().toISOString());
  } catch (e) {
    // Silencioso - no fallar por heartbeat
  }
}

/**
 * Disparador simple: se ejecuta cuando una PERSONA edita la hoja a mano en
 * Google Sheets (las escrituras de la app no lo activan; esas ya llaman a
 * actualizarHeartbeat). Asi los paneles abiertos ven tambien los cambios
 * hechos directamente en la hoja, en pocos segundos.
 * No requiere instalacion: basta con publicar esta version del script.
 */
function onEdit(e) {
  try {
    var hoja = e && e.range ? e.range.getSheet().getName() : '';
    if (hoja === 'CONFIG') return; // editar el propio heartbeat no cuenta
    actualizarHeartbeat();
  } catch (err) {
    // Silencioso: nunca bloquear la edicion del usuario
  }
}

function obtenerHeartbeat(data) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName('CONFIG');
    if (!sheet) return { success: true, heartbeat: null };
    
    var heartbeat = String(sheet.getRange('F2').getValue() || '');
    return { success: true, heartbeat: heartbeat };
  } catch (error) {
    return { success: false, heartbeat: null };
  }
}

// ============================================
// ESTADOS
// ============================================

function __obtenerHojaEstados_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('ESTADOS');
  if (!sheet) {
    sheet = ss.insertSheet('ESTADOS');
    sheet.getRange('A1:C1').setValues([['MES', 'AREA', 'ESTADO']]);
    sheet.getRange('A1:C1').setFontWeight('bold').setBackground('#1E3A5F').setFontColor('#FFFFFF');
    sheet.setFrozenRows(1);
    return sheet;
  }

  var datos = sheet.getDataRange().getValues();
  var cabecera = (datos[0] || []);
  var formatoNuevo = String(cabecera[0] || '').trim().toUpperCase() === 'MES';
  if (formatoNuevo) { sheet.getRange('A1:C1').setValues([['MES', 'AREA', 'ESTADO']]); return sheet; }

  var mesActivo;
  try { var cfg = ss.getSheetByName('CONFIG'); if (cfg) mesActivo = String(cfg.getRange('A2').getValue() || 'AGOSTO').trim(); } catch (e) {}
  if (!mesActivo) mesActivo = 'AGOSTO';

  var filas = [];
  for (var i = 1; i < datos.length; i++) {
    var area = String(datos[i][0] || '').trim();
    var estado = String(datos[i][1] || '').trim();
    if (!area || !estado) continue;
    filas.push([mesActivo, area, estado]);
  }
  sheet.clearContents();
  sheet.getRange('A1:C1').setValues([['MES', 'AREA', 'ESTADO']]);
  sheet.getRange('A1:C1').setFontWeight('bold').setBackground('#1E3A5F').setFontColor('#FFFFFF');
  if (filas.length > 0) sheet.getRange(2, 1, filas.length, 3).setValues(filas);
  sheet.setFrozenRows(1);
  return sheet;
}

// Misma normalizacion que el front y el backend: sin tildes, mayusculas y
// espacios simples. Asi 'ÁREA X ' y 'AREA X' son la misma area.
function __normEstado_(s) {
  return String(s == null ? '' : s)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .trim().toUpperCase().replace(/\s+/g, ' ');
}

// Escribe el estado de VARIAS areas de un mes en una sola pasada y bajo
// candado. Corrige las inconsistencias de bloqueo:
//  - sin candado, dos escrituras simultaneas (admin + jefe que finaliza, o
//    un lote) podian agregar la misma area dos veces;
//  - con filas repetidas solo se actualizaba la PRIMERA y cada pantalla leia
//    una fila distinta (una decia "Bloqueada" y otra "Disponible").
// Ahora se actualizan TODAS las filas repetidas.
function __setEstadosAreas_(mes, areas, estado) {
  return __conLock_(function() {
    var sheet = __obtenerHojaEstados_();
    var datos = sheet.getDataRange().getValues();
    var mesN = __normEstado_(mes);
    var pendientes = {};
    areas.forEach(function(a) {
      var nombre = String(a || '').trim();
      if (nombre) pendientes[__normEstado_(nombre)] = nombre;
    });
    var claves = Object.keys(pendientes);
    if (!claves.length) return { success: true, actualizadas: 0 };

    var vistas = {};
    var columna = [];
    var cambio = false;
    for (var i = 1; i < datos.length; i++) {
      var actual = datos[i][2];
      if (__normEstado_(datos[i][0]) === mesN) {
        var clave = __normEstado_(datos[i][1]);
        if (pendientes.hasOwnProperty(clave)) {
          vistas[clave] = true;
          if (actual !== estado) { actual = estado; cambio = true; }
        }
      }
      columna.push([actual]);
    }
    if (cambio && columna.length) sheet.getRange(2, 3, columna.length, 1).setValues(columna);

    var nuevas = claves.filter(function(c) { return !vistas[c]; })
      .map(function(c) { return [mes, pendientes[c], estado]; });
    if (nuevas.length) sheet.getRange(sheet.getLastRow() + 1, 1, nuevas.length, 3).setValues(nuevas);
    SpreadsheetApp.flush();
    return { success: true, actualizadas: claves.length };
  });
}

function __respuestaEstado_(res, extra) {
  if (!res || res.success === false) return res || { success: false, error: 'No se pudo guardar el estado' };
  for (var k in extra) res[k] = extra[k];
  return res;
}

function marcarFinalizado(data) {
  try {
    var mes = String(data.mes || data.hoja || '').trim();
    var area = String(data.area || '').trim();
    if (!mes || !area) return { success: false, error: 'Falta mes o area' };
    return __respuestaEstado_(__setEstadosAreas_(mes, [area], 'FINALIZADO'), { mes: mes, area: area, estado: 'FINALIZADO' });
  } catch (error) { return { success: false, error: error.toString() }; }
}

function desmarcarFinalizado(data) {
  try {
    var mes = String(data.mes || data.hoja || '').trim();
    var area = String(data.area || '').trim();
    if (!mes || !area) return { success: false, error: 'Falta mes o area' };
    return __respuestaEstado_(__setEstadosAreas_(mes, [area], 'DISPONIBLE'), { mes: mes, area: area, estado: 'DISPONIBLE' });
  } catch (error) { return { success: false, error: error.toString() }; }
}

function marcarLoteFinalizado(data) {
  try {
    var mes = String(data.mes || data.hoja || '').trim();
    if (!mes) return { success: false, error: 'Falta mes' };
    var areas = Array.isArray(data.areas) ? data.areas : [];
    return __respuestaEstado_(__setEstadosAreas_(mes, areas, 'FINALIZADO'), { mes: mes, estado: 'FINALIZADO' });
  } catch (error) { return { success: false, error: error.toString() }; }
}

function desmarcarLoteFinalizado(data) {
  try {
    var mes = String(data.mes || data.hoja || '').trim();
    if (!mes) return { success: false, error: 'Falta mes' };
    var areas = Array.isArray(data.areas) ? data.areas : [];
    return __respuestaEstado_(__setEstadosAreas_(mes, areas, 'DISPONIBLE'), { mes: mes, estado: 'DISPONIBLE' });
  } catch (error) { return { success: false, error: error.toString() }; }
}

function inicializarEstructura(data) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    __obtenerHojaEstados_();

    var hojaConfig = ss.getSheetByName('CONFIG');
    if (!hojaConfig) {
      hojaConfig = ss.insertSheet('CONFIG');
      hojaConfig.getRange('A1:E1').setValues([['hojaActiva', 'mes', 'anio', 'actualizadoPor', 'timestamp']]);
    }
    var v = (data && (data.valores || data)) || {};
    if (v.hojaActiva) {
      hojaConfig.getRange('A2:E2').setValues([
        [
          v.hojaActiva || 'AGOSTO', v.mes || new Date().getMonth() + 1,
          v.anio || new Date().getFullYear(), v.actualizadoPor || 'Sistema',
          v.timestamp || new Date().toISOString()
        ]
      ]);
    }

    __crearHojaSolicitudes_();

    if (!ss.getSheetByName('CAMBIOS')) {
      var cambios = ss.insertSheet('CAMBIOS');
      cambios.getRange('A1:I1').setValues([
        ['FECHA', 'HORA', 'RESPONSABLE', 'TRABAJADOR', 'DIA', 'TURNO_ANTERIOR', 'TURNO_NUEVO', 'TIPO', 'AREA']
      ]);
      cambios.getRange('A1:I1').setFontWeight('bold').setBackground('#1E3A5F').setFontColor('#FFFFFF');
      cambios.setFrozenRows(1);
    }
    if (!ss.getSheetByName('DESCANSOS_MEDICOS')) {
      var descansos = ss.insertSheet('DESCANSOS_MEDICOS');
      descansos.getRange('A1:P1').setValues([
        ['FECHA_REGISTRO', 'PERSONAL_NOMBRE', 'PERSONAL_GRADO', 'PERSONAL_DNI', 'PERSONAL_AREA', 'MEDICO_NOMBRE', 'MEDICO_ESPECIALIDAD', 'FECHA_INICIO', 'FECHA_FIN', 'DIAS_DESCANSO', 'DIAGNOSTICO', 'OBSERVACIONES', 'HOJA_ROL', 'FILA_ROL', 'DIAS_MARCADOS', 'REGISTRADO_POR']
      ]);
      descansos.getRange('A1:P1').setFontWeight('bold').setBackground('#059669').setFontColor('#FFFFFF');
      descansos.setFrozenRows(1);
    }
    if (!ss.getSheetByName('VACACIONES')) {
      var vacaciones = ss.insertSheet('VACACIONES');
      vacaciones.getRange('A1:K1').setValues([
        ['FECHA_REGISTRO', 'PERSONAL_NOMBRE', 'PERSONAL_GRADO', 'PERSONAL_DNI', 'PERSONAL_AREA', 'FECHA_INICIO', 'FECHA_FIN', 'DIAS_VACACIONES', 'OBSERVACIONES', 'HOJA_ROL', 'REGISTRADO_POR']
      ]);
      vacaciones.getRange('A1:K1').setFontWeight('bold').setBackground('#2563EB').setFontColor('#FFFFFF');
      vacaciones.setFrozenRows(1);
    }

    return { success: true, hojas: ss.getSheets().map(function(s) { return s.getName(); }) };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

// ============================================
// SOLICITUDES DE CAMBIO
// ============================================

var __HEADER_SOLICITUDES_ = [
  'id', 'fecha_solicitud', 'solicitante', 'area_solicitante',
  'hoja', 'mes', 'anio', 'dias', 'tipo_cambio', 'motivo', 'pormenores',
  'estado', 'revisado_por', 'fecha_revision', 'observacion_revision',
  'p1_trabajador', 'p1_dni', 'p1_fila', 'p1_area',
  'p1_turno_actual', 'p1_turno_actual_nombre',
  'p1_turno_solicitado', 'p1_turno_solicitado_nombre',
  'p2_trabajador', 'p2_dni', 'p2_fila', 'p2_area',
  'p2_turno_actual', 'p2_turno_actual_nombre',
  'p2_turno_solicitado', 'p2_turno_solicitado_nombre',
  'detalle'
];

// Copia del catalogo (backend/app/utils/turnos.py) solo para el flujo
// antiguo actualizarSolicitudCambio; el backend actual envia el nombre.
var __CODIGO_A_NOMBRE_ = {
  'M': 'MA\u00D1ANA',
  'T': 'TARDE',
  'F': 'FRANCO',
  'MT': '12 HRS M',
  'N': '12 HRS N',
  'FE': 'FERIADO',
  'V': 'VACACIONES',
  'FS': 'FALTO AL SERVICIO',
  'LG': 'LICENCIA DE GRAVIDEZ',
  'DM': 'DESCANSO MEDICO',
  'L12': 'LEY 12633',
  'H': 'HOSPITALIZADO',
  'C': 'COMISION',
  'PR': 'PERMISO DE RADIACION',
  'AVC': 'ADAPTACION A LA VIDA CIVIL',
  'LEGF': 'LICENCIA ENFERMEDAD GRAVE FAMILIAR',
  'PCV': 'PERMISO A CUENTA DE VACACIONES',
  'RL': 'REFERIDO A LIMA',
  'SL': 'SOMETIDO A LEY',
  '24': '24 X 48',
  'SC': 'SERVICIO CONTINUO',
  'EXT': 'EXTERNO',
  'R': 'RETEN',
  'S': 'SERVICIO',
  'M/N': 'MA\u00D1ANA - 12 HRS N',
  'T/N': 'TARDE - 12 HRS N',
  'ADM': 'ADMINISTRATIVO',
  'LFC': 'LICENCIA FALLECIMIENTO CONYUGUE',
  'PP': 'PAPELETA DE PERMISO',
  'COU': 'CAMBIADO OTRA UNIDAD',
  '24M': '24 HRS MTN',
  'LP': 'LICENCIA POR PATERNIDAD',
  'PD': 'OFICIAL DE PERMANENCIA (DIURNO)',
  'PN': 'OFICIAL DE PERMANENCIA (NOCTURNO)',
  'PM': 'OFICIAL DE PERMANENCIA (MA\u00D1ANA)',
  'PT': 'OFICIAL DE PERMANENCIA (TARDE)',
  'CD': 'CLASE DE DIA'
};

function __crearHojaSolicitudes_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var hoja = ss.getSheetByName('SOLICITUDES_CAMBIOS');
  if (!hoja) {
    hoja = ss.insertSheet('SOLICITUDES_CAMBIOS');
    hoja.appendRow(__HEADER_SOLICITUDES_);
    hoja.getRange(1, 1, 1, __HEADER_SOLICITUDES_.length).setFontWeight('bold');
    return hoja;
  }
  var ultimaColumna = hoja.getLastColumn();
  if (ultimaColumna < __HEADER_SOLICITUDES_.length) {
    hoja.getRange(1, ultimaColumna + 1, 1, __HEADER_SOLICITUDES_.length - ultimaColumna)
      .setValues([__HEADER_SOLICITUDES_.slice(ultimaColumna)]);
  }
  return hoja;
}

function __valorCelda_(codigo) {
  codigo = String(codigo || '').trim();
  if (!codigo || codigo === 'S/T' || codigo === 'SIN TURNO') return '';
  return __CODIGO_A_NOMBRE_[codigo] || codigo;
}

function __codigosUnicos_(cambios, campo) {
  var vistos = {};
  var out = [];
  (cambios || []).forEach(function(c) {
    var v = String(c[campo] || '').trim();
    if (v && !vistos[v]) { vistos[v] = 1;
      out.push(v); }
  });
  return out.join(',');
}

function __filasParticipante_(d, i) {
  var p = (d.participantes && d.participantes[i]) || {};
  var cambios = p.cambios || [];
  var tieneCambios = cambios.length > 0;
  return [
    String(p.trabajador || p.nombre || '').trim(),
    String(p.dni || '').trim(),
    Number(p.fila) || 0,
    String(p.area || '').trim(),
    tieneCambios ? __codigosUnicos_(cambios, 'actual') : String(p.turno_actual || '').trim(),
    String(p.turno_actual_nombre || '').trim(),
    tieneCambios ? __codigosUnicos_(cambios, 'nuevo') : String(p.turno_solicitado || '').trim(),
    String(p.turno_solicitado_nombre || '').trim()
  ];
}

function __detalleJSON_(d) {
  // Incluir cadena multinivel + historial ademas de participantes
  return JSON.stringify({
    participantes: (d.participantes || []).map(function(p) {
      return {
        fila: Number(p.fila) || 0,
        trabajador: String(p.trabajador || '').trim(),
        area: String(p.area || '').trim(),
        cambios: (p.cambios || []).map(function(c) {
          return { dia: Number(c.dia) || 0, actual: String(c.actual || '').trim(), nuevo: String(c.nuevo || '').trim() };
        })
      };
    }),
    cadena: d.cadena || [{ nombre: 'Administrador', nivel: 4 }],
    nivel_actual: Number(d.nivel_actual) || 4,
    historial_aprobaciones: d.historial_aprobaciones || []
  });
}

function registrarSolicitudCambio(params) {
  try {
    var d = params.datos || params;
    var hoja = __crearHojaSolicitudes_();
    var filas = hoja.getDataRange().getValues();
    var maxId = 0;
    for (var i = 1; i < filas.length; i++) {
      var v = Number(filas[i][0]);
      if (!isNaN(v) && v > maxId) maxId = v;
    }
    var nuevoId = maxId + 1;

    var dias = Array.isArray(d.dias) ? d.dias.join(',') : String(d.dias || '');
    var p1 = __filasParticipante_(d, 0);
    var p2 = __filasParticipante_(d, 1);

    hoja.appendRow([
      nuevoId, new Date().toISOString(),
      String(d.solicitante || ''), String(d.area_solicitante || ''),
      String(d.hoja || ''), Number(d.mes) || 0, Number(d.anio) || 0,
      dias,
      String(d.tipo_cambio || ''), String(d.motivo || ''), String(d.pormenores || ''),
      'PENDIENTE', '', '', '',
      p1[0], p1[1], p1[2], p1[3], p1[4], p1[5], p1[6], p1[7],
      p2[0], p2[1], p2[2], p2[3], p2[4], p2[5], p2[6], p2[7],
      __detalleJSON_(d)
    ]);

    return { ok: true, id: nuevoId };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

function __aplicarDetalleMes_(ss, hojaMes, detalle, responsable) {
  if (!hojaMes || !detalle) return;
  var sh = ss.getSheetByName(hojaMes);
  if (!sh) return;
  var obj;
  try { obj = JSON.parse(detalle); } catch (e) { return; }
  var ultimaFila = sh.getMaxRows();

  (obj.participantes || []).forEach(function(p) {
    var filaNum = Number(p.fila);
    if (!filaNum || filaNum < 1 || filaNum > ultimaFila) return;

    var grado = String(sh.getRange('B' + filaNum).getValue() || '').trim();
    var nombre = String(sh.getRange('C' + filaNum).getValue() || '').trim();
    var trabajador = grado + ' ' + nombre;
    var area = String(p.area || sh.getRange('D' + filaNum).getValue() || '').trim();

    (p.cambios || []).forEach(function(c) {
      var dia = Number(c.dia);
      if (!dia || dia < 1 || dia > 31) return;
      var valorNuevo = __valorCelda_(c.nuevo);
      var actual = String(c.actual || '').trim();
      var actualNombre = actual ? (__CODIGO_A_NOMBRE_[actual] || actual) : 'SIN ASIGNAR';

      sh.getRange(filaNum, 5 + dia).setValue(valorNuevo);
      registrarEnCambios({
        fecha: new Date(),
        hora: new Date().toTimeString().split(' ')[0],
        responsable: responsable || 'ADMIN',
        trabajador: trabajador,
        dia: dia,
        turnoAnterior: actualNombre,
        turnoNuevo: valorNuevo || 'SIN ASIGNAR',
        tipo: 'SOLICITUD_APROBADA',
        area: area
      });
    });
  });
}

function actualizarSolicitudCambio(params) {
  try {
    var id = String(params.id || '').trim();
    var estado = String(params.estado || 'PENDIENTE').toUpperCase();
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var hoja = ss.getSheetByName('SOLICITUDES_CAMBIOS');
    if (!hoja) return { ok: false, error: 'Hoja SOLICITUDES_CAMBIOS no existe' };

    var rango = hoja.getDataRange();
    var filas = rango.getValues();
    var idx = -1;
    for (var i = 1; i < filas.length; i++) {
      if (String(filas[i][0]).trim() === id) { idx = i; break; }
    }
    if (idx === -1) return { ok: false, error: 'Solicitud no encontrada: ' + id };

    var fila = filas[idx];
    fila[11] = estado;
    fila[12] = String(params.revisadoPor || 'ADMIN');
    fila[13] = new Date().toISOString();
    fila[14] = String(params.observacion || '');

    // Guardar cadena multinivel en columna detalle (index 31) si se proporciona
    if (params.detalle && fila.length > 31) {
      fila[31] = String(params.detalle);
    } else if (params.detalle && fila.length <= 31) {
      // Extender el array si la fila no tiene suficientes columnas
      while (fila.length <= 31) fila.push('');
      fila[31] = String(params.detalle);
    }

    if (estado === 'APROBADO') {
      var hojaMes = String(fila[4] || '');
      var detalle = fila.length > 31 ? String(fila[31] || '') : '';
      if (detalle) __aplicarDetalleMes_(ss, hojaMes, detalle, String(params.revisadoPor || 'ADMIN'));
    }

    hoja.getRange(idx + 1, 1, 1, fila.length).setValues([fila]);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

// ============================================
// PADRON DE PERSONAL (hoja PERSONAL) Y GENERACION DE MESES
// ============================================
// La hoja PERSONAL es la UNICA fuente de quien trabaja y en que area.
// Las pestanas de mes guardan una copia (A:E) para que el rol del mes quede
// como historico: los cambios del padron se aplican a la hoja del mes actual
// y a las siguientes, nunca a meses pasados.
//
// Nombre de las pestanas de mes (misma regla que backend y frontend):
//   anio <= 2026 -> "NOVIEMBRE"      anio >= 2027 -> "ENERO 2027"

var ANIO_LEGADO = 2026;
var PADRON_HOJA = 'PERSONAL';
var PADRON_HEADER = ['DNI', 'GRADO', 'APELLIDOS Y NOMBRES', 'AREA', 'MEDICOS',
  'ESTADO', 'FECHA_ALTA', 'FECHA_BAJA', 'ACTUALIZADO_POR', 'ACTUALIZADO_EN'];
var PADRON_COLS = PADRON_HEADER.length;
var COL_DIA_1 = 6;      // F
var DIAS_COLUMNAS = 31; // F..AJ
var RE_HOJA_MES = /^(ENERO|FEBRERO|MARZO|ABRIL|MAYO|JUNIO|JULIO|AGOSTO|SEPTIEMBRE|OCTUBRE|NOVIEMBRE|DICIEMBRE)( \d{4})?$/;

function __nombreHojaMes_(mes, anio) {
  var base = CONFIG.MESES[Number(mes) - 1];
  if (!base) return '';
  return Number(anio) <= ANIO_LEGADO ? base : base + ' ' + Number(anio);
}

function __normTxt_(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().replace(/\s+/g, ' ').trim();
}

function __ahoraIso_() { return new Date().toISOString(); }

function __hojaPadron_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(PADRON_HOJA);
  if (!sh) {
    sh = ss.insertSheet(PADRON_HOJA);
    sh.getRange(1, 1, 1, PADRON_COLS).setValues([PADRON_HEADER])
      .setFontWeight('bold').setBackground('#188C5D').setFontColor('#FFFFFF');
    sh.setFrozenRows(1);
    // DNI como TEXTO: evita que se convierta en fecha o pierda ceros.
    sh.getRange('A:A').setNumberFormat('@');
  }
  return sh;
}

function __leerPadron_(sh) {
  var n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, PADRON_COLS).getDisplayValues();
}

// Busca la fila de una persona por DNI o, si no tiene DNI, por nombre.
// `valores` empieza en la fila `desde` de la hoja. -1 si no esta o es ambigua.
function __buscarPersona_(valores, clave, desde) {
  var dni = String((clave && clave.dni) || '').trim();
  var nombre = __normTxt_(clave && clave.nombre);
  var porDni = [], porNombre = [];
  for (var i = 0; i < valores.length; i++) {
    var rDni = String(valores[i][0] || '').trim();
    var rNom = __normTxt_(valores[i][2]);
    if (dni && rDni === dni) porDni.push(i);
    if (nombre && rNom === nombre) porNombre.push(i);
  }
  if (porDni.length === 1) return porDni[0] + desde;
  if (porDni.length > 1) {
    var ambos = porDni.filter(function (i) { return __normTxt_(valores[i][2]) === nombre; });
    return ambos.length === 1 ? ambos[0] + desde : -1;
  }
  return porNombre.length === 1 ? porNombre[0] + desde : -1;
}

// Escribe A:E de una persona en una pestana de mes. Si no esta, agrega una
// fila AL FINAL copiando formato y formulas de la ultima fila: los numeros de
// fila existentes NO cambian (solicitudes y marcas siguen apuntando bien).
// modo: 'completo' | 'soloArea' | 'soloAreaSinInsertar'
function __aplicarPersonaEnHoja_(ss, nombreHoja, clave, persona, modo) {
  var sh = ss.getSheetByName(nombreHoja);
  if (!sh) return { hoja: nombreHoja, accion: 'sin_hoja' };
  var ultima = sh.getLastRow();
  var valores = ultima >= 2 ? sh.getRange(2, 1, ultima - 1, 5).getDisplayValues() : [];
  var fila = __buscarPersona_(valores, clave, 2);
  if (fila === -1 && persona.dni && clave.dni !== persona.dni) {
    fila = __buscarPersona_(valores, { dni: persona.dni, nombre: persona.nombre }, 2);
  }

  if (fila !== -1) {
    if (modo === 'completo') {
      sh.getRange(fila, 1).setNumberFormat('@');
      sh.getRange(fila, 1, 1, 5).setValues([[persona.dni, persona.grado, persona.nombre,
        persona.area, persona.medico]]);
    } else {
      sh.getRange(fila, 4).setValue(persona.area);
    }
    return { hoja: nombreHoja, fila: fila, accion: 'actualizada' };
  }
  if (modo !== 'completo') return { hoja: nombreHoja, accion: 'no_encontrada' };

  var cols = sh.getMaxColumns();
  sh.insertRowAfter(Math.max(ultima, 1));
  var nueva = Math.max(ultima, 1) + 1;
  if (ultima >= 2) {
    sh.getRange(ultima, 1, 1, cols).copyTo(sh.getRange(nueva, 1, 1, cols));
  }
  sh.getRange(nueva, COL_DIA_1, 1, DIAS_COLUMNAS).clearContent();
  sh.getRange(nueva, 1).setNumberFormat('@');
  sh.getRange(nueva, 1, 1, 5).setValues([[persona.dni, persona.grado, persona.nombre,
    persona.area, persona.medico]]);
  return { hoja: nombreHoja, fila: nueva, accion: 'agregada' };
}

function __personaDesde_(d) {
  return {
    dni: String(d.dni || '').trim(),
    grado: String(d.grado || '').trim().toUpperCase(),
    nombre: String(d.nombre || '').trim().toUpperCase().replace(/\s+/g, ' '),
    area: String(d.area || '').trim().toUpperCase().replace(/\s+/g, ' '),
    medico: (d.medico === true || String(d.medico).toUpperCase() === 'TRUE') ? 'TRUE' : 'FALSE'
  };
}

function __conLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { success: false, error: 'El sistema esta ocupado, intente en unos segundos' };
  try { return fn(); } finally { lock.releaseLock(); }
}

// Crea el padron a partir de una pestana de mes (solo si esta vacio).
// data = { hojaOrigen: 'DICIEMBRE', responsable, forzar? }
function padronInicializar(data) {
  return __conLock_(function () {
    try {
      var ss = SpreadsheetApp.getActiveSpreadsheet();
      var padron = __hojaPadron_();
      if (padron.getLastRow() > 1 && !data.forzar) {
        return { success: false, error: 'El padron PERSONAL ya tiene datos' };
      }
      var origen = ss.getSheetByName(String(data.hojaOrigen || ''));
      if (!origen) return { success: false, error: 'No existe la hoja ' + data.hojaOrigen };
      var n = origen.getLastRow();
      if (n < 2) return { success: false, error: 'La hoja ' + data.hojaOrigen + ' no tiene personal' };

      var datos = origen.getRange(2, 1, n - 1, 5).getDisplayValues();
      var ahora = __ahoraIso_();
      var resp = String(data.responsable || 'ADMIN');
      var filas = [], sinDni = [], vistos = {}, duplicados = {};
      datos.forEach(function (r) {
        var p = __personaDesde_({ dni: r[0], grado: r[1], nombre: r[2], area: r[3], medico: r[4] });
        if (!p.nombre) return;
        if (!p.dni) {
          sinDni.push(p.nombre);
        } else if (vistos[p.dni]) {
          duplicados[p.dni] = (duplicados[p.dni] || [vistos[p.dni]]).concat([p.nombre]);
        } else {
          vistos[p.dni] = p.nombre;
        }
        filas.push([p.dni, p.grado, p.nombre, p.area, p.medico, 'ACTIVO', ahora, '', resp, ahora]);
      });
      if (padron.getLastRow() > 1) padron.getRange(2, 1, padron.getLastRow() - 1, PADRON_COLS).clearContent();
      if (filas.length) {
        padron.getRange(2, 1, filas.length, 1).setNumberFormat('@');
        padron.getRange(2, 1, filas.length, PADRON_COLS).setValues(filas);
      }
      var dups = Object.keys(duplicados).map(function (k) { return { dni: k, nombres: duplicados[k] }; });
      return { success: true, total: filas.length, sinDni: sinDni, dniDuplicados: dups };
    } catch (e) { return { success: false, error: e.toString() }; }
  });
}

// Alta o edicion de una persona. Se aplica al padron y a las pestanas `hojas`.
// data = { modo: 'alta'|'editar', persona: {dni,grado,nombre,area,medico},
//          clave: {dni,nombre} (registro a editar), hojas: [...], responsable }
function padronGuardar(data) {
  return __conLock_(function () {
    try {
      var ss = SpreadsheetApp.getActiveSpreadsheet();
      var padron = __hojaPadron_();
      var p = __personaDesde_(data.persona || {});
      var modo = data.modo === 'editar' ? 'editar' : 'alta';
      if (!p.nombre || !p.grado || !p.area) return { success: false, error: 'Grado, nombre y area son obligatorios' };
      if (modo === 'alta' && !p.dni) return { success: false, error: 'El DNI es obligatorio' };

      var valores = __leerPadron_(padron);
      var clave = modo === 'editar' ? (data.clave || {}) : { dni: p.dni, nombre: p.nombre };
      var filaPadron = modo === 'editar' ? __buscarPersona_(valores, clave, 2) : -1;
      if (modo === 'editar' && filaPadron === -1) return { success: false, error: 'No se encontro a la persona en el padron' };

      if (p.dni) {
        for (var i = 0; i < valores.length; i++) {
          if (String(valores[i][0]).trim() === p.dni && (i + 2) !== filaPadron) {
            return { success: false, error: 'Ya existe una persona con DNI ' + p.dni + ': ' + valores[i][2] };
          }
        }
      }

      var ahora = __ahoraIso_();
      var resp = String(data.responsable || 'ADMIN');
      if (modo === 'alta') {
        filaPadron = padron.getLastRow() + 1;
        padron.getRange(filaPadron, 1).setNumberFormat('@');
        padron.getRange(filaPadron, 1, 1, PADRON_COLS).setValues([[p.dni, p.grado, p.nombre, p.area,
          p.medico, 'ACTIVO', ahora, '', resp, ahora]]);
      } else {
        var actual = valores[filaPadron - 2];
        padron.getRange(filaPadron, 1).setNumberFormat('@');
        padron.getRange(filaPadron, 1, 1, PADRON_COLS).setValues([[p.dni, p.grado, p.nombre, p.area,
          p.medico, actual[5] || 'ACTIVO', actual[6] || '', actual[7] || '', resp, ahora]]);
      }

      // Una persona dada de baja no se agrega a los meses al editarla.
      var estado = modo === 'alta' ? 'ACTIVO' : String(valores[filaPadron - 2][5] || 'ACTIVO').toUpperCase();
      var modoHoja = estado === 'BAJA' ? 'soloAreaSinInsertar' : 'completo';
      var pHoja = estado === 'BAJA' ? { area: 'SIN_SERVICIO' } : p;
      var resultados = (data.hojas || []).map(function (h) {
        return __aplicarPersonaEnHoja_(ss, String(h), clave, pHoja, modoHoja);
      });
      return { success: true, persona: p, hojas: resultados };
    } catch (e) { return { success: false, error: e.toString() }; }
  });
}

// Baja: ESTADO=BAJA en el padron y area SIN_SERVICIO en las pestanas `hojas`.
// La fila NO se borra (el historico del mes queda intacto).
function padronBaja(data) {
  return __conLock_(function () {
    try {
      var ss = SpreadsheetApp.getActiveSpreadsheet();
      var padron = __hojaPadron_();
      var valores = __leerPadron_(padron);
      var clave = data.clave || {};
      var fila = __buscarPersona_(valores, clave, 2);
      if (fila === -1) return { success: false, error: 'No se encontro a la persona en el padron' };
      var ahora = __ahoraIso_();
      padron.getRange(fila, 6, 1, 5).setValues([['BAJA', valores[fila - 2][6] || '', ahora,
        String(data.responsable || 'ADMIN'), ahora]]);
      var resultados = (data.hojas || []).map(function (h) {
        return __aplicarPersonaEnHoja_(ss, String(h), clave, { area: 'SIN_SERVICIO' }, 'soloAreaSinInsertar');
      });
      return { success: true, hojas: resultados };
    } catch (e) { return { success: false, error: e.toString() }; }
  });
}

// Reactivar: ESTADO=ACTIVO con el area indicada; se aplica a `hojas`.
function padronReactivar(data) {
  return __conLock_(function () {
    try {
      var ss = SpreadsheetApp.getActiveSpreadsheet();
      var padron = __hojaPadron_();
      var valores = __leerPadron_(padron);
      var clave = data.clave || {};
      var fila = __buscarPersona_(valores, clave, 2);
      if (fila === -1) return { success: false, error: 'No se encontro a la persona en el padron' };
      var r = valores[fila - 2];
      var area = String(data.area || '').trim().toUpperCase();
      if (!area || area === 'SIN_SERVICIO') return { success: false, error: 'Indique el area de destino' };
      var ahora = __ahoraIso_();
      padron.getRange(fila, 4).setValue(area);
      padron.getRange(fila, 6, 1, 5).setValues([['ACTIVO', r[6] || ahora, '',
        String(data.responsable || 'ADMIN'), ahora]]);
      var p = __personaDesde_({ dni: r[0], grado: r[1], nombre: r[2], area: area, medico: r[4] });
      var resultados = (data.hojas || []).map(function (h) {
        return __aplicarPersonaEnHoja_(ss, String(h), clave, p, 'completo');
      });
      return { success: true, hojas: resultados };
    } catch (e) { return { success: false, error: e.toString() }; }
  });
}

// Crea la pestana de un mes copiando una pestana modelo y cargando el padron.
// data = { mes: 1..12, anio: 2027, plantilla: 'DICIEMBRE', responsable }
// Idempotente: si la pestana ya existe NO la toca.
function generarMes(data) {
  return __conLock_(function () {
    try {
      var ss = SpreadsheetApp.getActiveSpreadsheet();
      var mes = Number(data.mes), anio = Number(data.anio);
      var nombre = __nombreHojaMes_(mes, anio);
      if (!nombre) return { success: false, error: 'Mes o anio invalido' };
      if (ss.getSheetByName(nombre)) return { success: true, creada: false, hoja: nombre };

      var plantilla = ss.getSheetByName(String(data.plantilla || ''));
      if (!plantilla) return { success: false, error: 'No existe la pestana modelo ' + data.plantilla };

      var padron = ss.getSheetByName(PADRON_HOJA);
      var activos = padron ? __leerPadron_(padron).filter(function (r) {
        return String(r[2] || '').trim() && String(r[5] || '').trim().toUpperCase() !== 'BAJA';
      }) : [];
      if (!activos.length) return { success: false, error: 'El padron PERSONAL esta vacio: inicialicelo primero' };

      var copia = plantilla.copyTo(ss);
      copia.setName(nombre);

      // Ubicarla despues de la ultima pestana de mes existente.
      var hojas = ss.getSheets(), pos = hojas.length;
      for (var i = 0; i < hojas.length; i++) {
        var t = hojas[i].getName();
        if (t !== nombre && RE_HOJA_MES.test(t)) pos = i + 2;
      }
      ss.setActiveSheet(copia);
      ss.moveActiveSheet(Math.min(pos, ss.getSheets().length));

      var n = activos.length;
      var cols = copia.getMaxColumns();
      var existentes = Math.max(copia.getLastRow() - 1, 0);
      if (existentes < n) {
        copia.insertRowsAfter(Math.max(copia.getLastRow(), 1), n - existentes);
        if (existentes >= 1) {
          copia.getRange(2, 1, 1, cols).copyTo(copia.getRange(existentes + 2, 1, n - existentes, cols));
        }
      } else if (existentes > n) {
        copia.deleteRows(n + 2, existentes - n);
      }

      copia.getRange(2, 1, n, 1).setNumberFormat('@');
      copia.getRange(2, 1, n, 5).setValues(activos.map(function (r) { return [r[0], r[1], r[2], r[3], r[4]]; }));
      copia.getRange(2, COL_DIA_1, n, DIAS_COLUMNAS).clearContent();

      // Encabezado de dias como numero de serie de fecha (no depende de la
      // zona horaria del script). El formato "ddd-dmmm" viene de la plantilla.
      var diasMes = new Date(anio, mes, 0).getDate();
      var base = Date.UTC(1899, 11, 30);
      var encabezado = [];
      for (var d = 1; d <= DIAS_COLUMNAS; d++) {
        encabezado.push(d <= diasMes ? Math.round((Date.UTC(anio, mes - 1, d) - base) / 86400000) : '');
      }
      copia.getRange(1, COL_DIA_1, 1, DIAS_COLUMNAS).setValues([encabezado]);

      return { success: true, creada: true, hoja: nombre, personal: n, dias: diasMes };
    } catch (e) { return { success: false, error: e.toString() }; }
  });
}

// ============================================
// FUNCIONES AUXILIARES
// ============================================

function columnaFin(inicio, cantidad) {
  var idxInicio = columnaAIndice(inicio);
  return indiceAColumna(idxInicio + cantidad - 1);
}

function columnaAIndice(columna) {
  columna = columna.toUpperCase();
  var indice = 0;
  for (var i = 0; i < columna.length; i++) {
    indice = indice * 26 + (columna.charCodeAt(i) - 64);
  }
  return indice - 1;
}

function indiceAColumna(indice) {
  var letra = '';
  var n = indice;
  while (n >= 0) {
    letra = String.fromCharCode(65 + (n % 26)) + letra;
    n = Math.floor(n / 26) - 1;
  }
  return letra;
}

// ============================================
// CELDAS MODIFICADAS — Persistencia en Sheet
// ============================================

function ensureCeldaModificadaSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(CONFIG.SHEET_NAMES.CELDA_MODIFICADA);
  if (!sheet) {
    sheet = ss.insertSheet(CONFIG.SHEET_NAMES.CELDA_MODIFICADA);
    sheet.appendRow(['HOJA', 'FILA', 'DIA', 'VALOR_ANTERIOR', 'VALOR_NUEVO', 'RESPONSABLE', 'FECHA', 'TIPO']);
    sheet.setFrozenRows(1);
    var headerRange = sheet.getRange(1, 1, 1, 8);
    headerRange.setFontWeight('bold');
    headerRange.setBackground('#188C5D');
    headerRange.setFontColor('#FFFFFF');
  }
  return sheet;
}

function registrarCeldaModificada(data) {
  try {
    var sheet = ensureCeldaModificadaSheet();

    var hoja = data.hoja || '';
    var fila = parseInt(data.fila) || 0;
    var dia = parseInt(data.dia) || 0;
    var valorAnterior = data.valorAnterior || '';
    var valorNuevo = data.valorNuevo || '';
    var responsable = data.responsable || 'ADMIN';
    var tipo = data.tipo || 'directo';

    if (!hoja || !fila || !dia) return { success: false, error: 'Faltan parametros: hoja, fila, dia' };

    // Buscar si ya existe un registro para esta celda
    var datos = sheet.getDataRange().getValues();
    var existente = -1;
    for (var i = 1; i < datos.length; i++) {
      if (String(datos[i][0]) === hoja && parseInt(datos[i][1]) === fila && parseInt(datos[i][2]) === dia) {
        existente = i + 1; // 1-based row
        break;
      }
    }

    var filaData = [hoja, fila, dia, valorAnterior, valorNuevo, responsable, new Date(), tipo];

    if (existente > 0) {
      sheet.getRange(existente, 1, 1, 8).setValues([filaData]);
    } else {
      sheet.appendRow(filaData);
    }

    return { success: true, hoja: hoja, fila: fila, dia: dia };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

function cargarCeldasModificadas(data) {
  try {
    var sheet = ensureCeldaModificadaSheet();
    var hoja = data.hoja || '';
    if (!hoja) return { success: true, modificaciones: [] };

    var datos = sheet.getDataRange().getValues();
    var modificaciones = [];

    for (var i = 1; i < datos.length; i++) {
      if (String(datos[i][0]) === hoja) {
        modificaciones.push({
          fila: parseInt(datos[i][1]),
          dia: parseInt(datos[i][2]),
          valorAnterior: String(datos[i][3] || ''),
          valorNuevo: String(datos[i][4] || ''),
          responsable: String(datos[i][5] || ''),
          fecha: datos[i][6] ? new Date(datos[i][6]).toISOString() : '',
          tipo: String(datos[i][7] || 'directo')
        });
      }
    }

    return { success: true, modificaciones: modificaciones };
  } catch (error) {
    return { success: false, error: error.toString(), modificaciones: [] };
  }
}

function limpiarCeldasModificadas(data) {
  try {
    var sheet = ensureCeldaModificadaSheet();
    var hoja = data.hoja || '';

    if (!hoja) return { success: false, error: 'Falta parametro hoja' };

    var datos = sheet.getDataRange().getValues();
    var filasEliminar = [];

    for (var i = datos.length - 1; i >= 1; i--) {
      if (String(datos[i][0]) === hoja) {
        filasEliminar.push(i + 1); // 1-based
      }
    }

    filasEliminar.forEach(function(fila) {
      sheet.deleteRow(fila);
    });

    return { success: true, eliminadas: filasEliminar.length };
  } catch (error) {
    return { success: false, error: error.toString() };
  }
}

// ============================================
// FUNCIÓN DE TEST (para debugging)
// ============================================
// TEST
// ============================================
function testDoPost() {
  var testData = {
    accion: 'ping',
    hoja: 'AGOSTO'
  };

  var mockE = {
    postData: {
      contents: JSON.stringify(testData)
    }
  };

  var result = doPost(mockE);
  console.log('Test result:', result.getContent());
}