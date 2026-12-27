// src/components/ocr/ConstanciaSolicitudPDF.jsx
// La solicitud de cambio de turno en PDF (una hoja A4), con el mismo texto
// formal que se ve en pantalla (SolicitudFormal), el escudo en la cabecera,
// las firmas electronicas del conducto (quien, cargo, fecha, codigo) y el
// codigo de verificacion (huella SHA-256 del contenido que calcula el servidor).
import '../../utils/polyfillPdf';
import React from 'react';
import { Document, Page, Text, View, Image, StyleSheet, pdf } from '@react-pdf/renderer';
import { MESES } from './constantes';
import { codigoVerificacion, filasCruce, fechaDia, apellidos, nombreTurno, conGrado } from './SolicitudFormal';

const VERDE = '#188C5D';
const GRIS = '#64748b';
const HOSPITAL = 'Hospital Regional Policial Arequipa';

// Espaciado segun el aire disponible: a=1 holgado, a=0 compacto (mucho contenido).
const m = (compacto, holgado, a) => +(compacto + (holgado - compacto) * a).toFixed(2);
const estilos = (a) => StyleSheet.create({
  page: { paddingTop: m(26, 40, a), paddingBottom: m(40, 50, a), paddingHorizontal: m(40, 50, a), lineHeight: m(1.35, 1.55, a), fontFamily: 'Helvetica', color: '#334155' },
  cab: { flexDirection: 'row', alignItems: 'center', paddingBottom: m(8, 12, a), borderBottomWidth: 1.5, borderColor: VERDE },
  // 484x600 px: misma proporcion para que no se deforme.
  escudo: { width: 39, height: 48, objectFit: 'contain', marginRight: 12 },
  inst: { fontSize: 7.5, letterSpacing: 1.2, color: GRIS },
  hosp: { fontSize: 12, fontFamily: 'Helvetica-Bold', color: '#0f172a' },
  num: { marginLeft: 'auto', alignItems: 'flex-end' },
  k: { fontSize: 6.8, letterSpacing: 1, color: GRIS },
  numV: { fontSize: 10, fontFamily: 'Courier-Bold', color: '#0f172a' },
  titulo: { marginTop: m(10, 20, a), marginBottom: m(3, 8, a), fontSize: m(15, 17, a), lineHeight: 1.2, fontFamily: 'Helvetica-Bold', color: '#0f172a' },
  par: { flexDirection: 'row', marginTop: m(4, 7, a) },
  rot: { width: 74, fontSize: 7, letterSpacing: 1, color: GRIS, paddingTop: 2 },
  dato: { flex: 1, color: '#0f172a' },
  b: { fontFamily: 'Helvetica-Bold', color: '#0f172a' },
  p: { marginTop: m(6, 10, a), textAlign: 'justify' },
  rotSec: { marginTop: m(7, 14, a), marginBottom: m(1, 3, a), fontSize: 7, letterSpacing: 1, color: GRIS },
  tabla: { marginTop: m(5, 8, a), borderWidth: 0.6, borderColor: '#e2e8f0', borderRadius: 4 },
  th: { flexDirection: 'row', backgroundColor: '#f8fafc', borderBottomWidth: 0.6, borderColor: '#e2e8f0', fontSize: 6.8, letterSpacing: 0.5, color: GRIS },
  tr: { flexDirection: 'row', borderBottomWidth: 0.6, borderColor: '#f1f5f9' },
  td: { paddingVertical: m(2.5, 5, a), paddingHorizontal: m(6, 8, a) },
  chico: { fontSize: 7.5, color: GRIS },
  ok: { fontSize: 7, fontFamily: 'Helvetica-Bold', color: VERDE },
  mal: { fontSize: 7, fontFamily: 'Helvetica-Bold', color: '#b91c1c' },
  mono: { fontFamily: 'Courier', fontSize: 7.5, color: '#0f172a' },
  verif: { flexDirection: 'row', alignItems: 'center', lineHeight: 1, marginTop: m(9, 18, a), borderWidth: 0.6, borderColor: '#cbd5e1', borderLeftWidth: 2.5, borderLeftColor: VERDE, borderRadius: 4, paddingVertical: m(6, 9, a), paddingHorizontal: 10 },
  codigo: { fontFamily: 'Courier-Bold', fontSize: 12, letterSpacing: 1.2, color: '#0f172a' },
  pie: { position: 'absolute', bottom: m(16, 22, a), left: m(40, 50, a), right: m(40, 50, a), fontSize: 6.5, color: '#94a3b8', textAlign: 'center' },
});

// 24 h y sin "a. m.": evita el doble punto al cerrar la frase.
const fechaHora = (iso) => {
  const f = new Date(iso);
  return isNaN(f.getTime()) ? '' : f.toLocaleString('es-PE', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Lima' });
};

const fechaCorta = (iso) => {
  const f = new Date(iso);
  return isNaN(f.getTime()) ? '' : f.toLocaleString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Lima' });
};

const accionTexto = (h) => {
  if (h.registro) return 'Registró en el rol';
  if (h.devolucion_tecnica) return 'Devolvió (problema técnico)';
  if (h.nivel === 0) return h.accion === 'APROBADO' ? 'Aceptó el intercambio' : 'No aceptó el intercambio';
  return h.accion === 'APROBADO' ? 'Aprobó' : 'Denegó';
};

const celdaTh = (st, w, txt) => <Text style={[st.td, { width: w }]}>{txt}</Text>;

/** Cambio individual: fecha, turno programado y solicitado. */
const Detalle = ({ st, sol, p }) => (
  <View style={st.tabla}>
    <View style={st.th}>
      {celdaTh(st, '40%', 'FECHA')}{celdaTh(st, '30%', 'TURNO PROGRAMADO')}{celdaTh(st, '30%', 'TURNO SOLICITADO')}
    </View>
    {(p.cambios || []).map((c, i) => (
      <View key={i} style={st.tr} wrap={false}>
        <Text style={[st.td, { width: '40%' }]}>{fechaDia(sol, c.dia)}</Text>
        <Text style={[st.td, { width: '30%' }]}>{nombreTurno(c.turno_actual, c.turno_actual_nombre)}</Text>
        <Text style={[st.td, { width: '30%', fontFamily: 'Helvetica-Bold', color: VERDE }]}>{nombreTurno(c.turno_nuevo, c.turno_nuevo_nombre)}</Text>
      </View>
    ))}
  </View>
);

/** Lo que deja y lo que toma ese dia (Helvetica no tiene la flecha: va ›). */
const Paso = ({ st, c, w }) => (
  <Text style={[st.td, { width: w }]}>
    {c ? (
      <>
        <Text style={{ color: GRIS }}>{nombreTurno(c.turno_actual, c.turno_actual_nombre)}</Text>
        <Text style={{ color: '#94a3b8' }}>  ›  </Text>
        <Text style={{ fontFamily: 'Helvetica-Bold', color: VERDE }}>{nombreTurno(c.turno_nuevo, c.turno_nuevo_nombre)}</Text>
      </>
    ) : <Text style={{ color: '#cbd5e1' }}>— sin cambio</Text>}
  </Text>
);

/** Intercambio en cruz: una fila por dia, una columna por efectivo. */
const DetalleCruce = ({ st, sol, a, b }) => (
  <View style={st.tabla}>
    <View style={st.th}>
      {celdaTh(st, '28%', 'FECHA')}
      <Text style={[st.td, { width: '36%' }]}>{apellidos(a.nombre).toUpperCase()} <Text style={{ letterSpacing: 0 }}>· solicitante</Text></Text>
      <Text style={[st.td, { width: '36%' }]}>{apellidos(b.nombre).toUpperCase()} <Text style={{ letterSpacing: 0 }}>· compañero(a)</Text></Text>
    </View>
    {filasCruce(a, b).map(f => (
      <View key={f.dia} style={st.tr} wrap={false}>
        <Text style={[st.td, { width: '28%' }]}>
          {fechaDia(sol, f.dia)}
          {f.cruce ? <Text style={{ fontSize: 6.8, fontFamily: 'Helvetica-Bold', color: VERDE }}>{'   CRUZADO'}</Text> : null}
        </Text>
        <Paso st={st} c={f.a} w="36%" />
        <Paso st={st} c={f.b} w="36%" />
      </View>
    ))}
  </View>
);

// De mas holgado a mas compacto: se usa el primero que entra en una hoja.
const NIVELES = [
  { aire: 1, cuerpo: 9.5 }, { aire: 0.65, cuerpo: 9.5 }, { aire: 0.3, cuerpo: 9 },
  { aire: 0, cuerpo: 8.8 }, { aire: 0, cuerpo: 8 }, { aire: 0, cuerpo: 7.3 },
];

const Solicitud = ({ sol, verificacion, nivel = NIVELES[0], onPaginas }) => {
  const participantes = sol.participantes || [];
  const [p1, p2] = participantes;
  const intercambio = sol.tipo_cambio?.includes('INTERCAMBIO') && p2;
  const dir = (sol.cadena || []).find(c => c.nivel === 7);
  const director = dir?.nombre && dir.nombre !== 'Dirección' && !dir.nombre.includes(' / ') ? dir.nombre : '';
  const mes = `${MESES[(sol.mes || 1) - 1]?.toLowerCase()} de ${sol.anio}`;
  const quien = conGrado({ grado: sol.solicitante_grado || p1?.grado, nombre: sol.solicitante_nombre || p1?.nombre });
  const presentada = fechaHora(sol.creado_en || sol.fecha_solicitud);
  const porIndice = new Map((verificacion?.firmas || []).map(f => [f.indice, f]));
  const firmadas = (sol.historial || []).map((h, i) => ({ h, i })).filter(x => x.h.firma);
  const codigo = codigoVerificacion(verificacion?.hash_contenido);
  const id = String(sol.id || '').toUpperCase();
  const { aire, cuerpo } = nivel;
  const st = estilos(aire);

  return (
    <Document title={`Solicitud ${id}`} author={HOSPITAL} subject="Solicitud de cambio de turno de servicio">
      <Page size="A4" style={[st.page, { fontSize: cuerpo }]}>
        <View style={st.cab}>
          <Image src="/images/escudo-sanidad.png" style={st.escudo} />
          <View>
            <Text style={st.inst}>SANIDAD DE LA POLICÍA NACIONAL DEL PERÚ</Text>
            <Text style={st.hosp}>{HOSPITAL}</Text>
          </View>
          <View style={st.num}>
            <Text style={st.k}>SOLICITUD N°</Text>
            <Text style={st.numV}>{id}</Text>
          </View>
        </View>

        <Text style={st.titulo}>Solicitud</Text>
        <View style={st.par}>
          <Text style={st.rot}>SOLICITO</Text>
          <Text style={[st.dato, st.b]}>{intercambio ? 'Intercambio' : 'Cambio'} de turno de servicio · Rol de {mes}</Text>
        </View>
        <View style={st.par}>
          <Text style={st.rot}>SEÑOR</Text>
          <Text style={st.dato}>
            {director ? <Text style={st.b}>{director.toUpperCase()} · </Text> : null}
            <Text style={director ? { color: GRIS } : st.b}>Director del {HOSPITAL}</Text>
          </Text>
        </View>

        <Text style={[st.p, { marginTop: 9 }]}>
          <Text>Yo, </Text>
          <Text style={st.b}>{quien}</Text>
          {p1?.dni ? <Text>, identificado(a) con DNI N° <Text style={st.b}>{p1.dni}</Text></Text> : null}
          <Text>, en servicio en {p1?.area || sol.area_solicitante || 'la unidad'}, ante Ud. con el debido respeto me presento y expongo:</Text>
        </Text>

        {/* Primero el motivo; despues lo que se pide y su detalle. */}
        <Text style={st.rotSec}>MOTIVO</Text>
        <Text style={{ textAlign: 'justify' }}>{sol.motivo || '—'}</Text>
        {sol.pormenores ? (
          <>
            <Text style={st.rotSec}>PORMENORES</Text>
            <Text style={{ textAlign: 'justify' }}>{sol.pormenores}</Text>
          </>
        ) : null}

        <Text style={st.p}>
          Que, por el motivo expuesto, solicito se sirva autorizar el cambio de mi turno de servicio programado en el rol del mes de {mes}
          {intercambio
            ? <Text>, con <Text style={st.b}>{conGrado(p2)}</Text>{p2.dni ? `, identificado(a) con DNI N° ${p2.dni}` : ''}{p2.area ? `, en servicio en ${p2.area}` : ''}, con quien se realizará el cambio de turno, según el siguiente detalle:</Text>
            : ', según el siguiente detalle:'}
        </Text>
        {intercambio ? <DetalleCruce st={st} sol={sol} a={p1} b={p2} /> : p1 && <Detalle st={st} sol={sol} p={p1} />}

        <Text style={st.rotSec}>POR LO EXPUESTO</Text>
        <Text>Pido a Ud. acceder a mi solicitud por ser de justicia.</Text>
        <Text style={[st.chico, { marginTop: 4 }]}>
          Presentada electrónicamente por {quien}{p1?.dni ? ` (DNI ${p1.dni})` : ''} con su sesión en el sistema{presentada ? ` · Arequipa, ${presentada}` : ''}.
        </Text>

        <Text style={st.rotSec}>FIRMAS ELECTRÓNICAS DEL CONDUCTO REGULAR</Text>
        {firmadas.length === 0 ? (
          <Text style={{ color: GRIS }}>Aún sin firmas: la solicitud está en trámite.</Text>
        ) : (
          <View style={st.tabla}>
            <View style={st.th}>
              <Text style={[st.td, { width: '47%' }]}>FIRMANTE</Text>
              <Text style={[st.td, { width: '24%' }]}>DECISIÓN</Text>
              <Text style={[st.td, { width: '15%' }]}>FIRMA</Text>
              <Text style={[st.td, { width: '14%' }]}>CÓDIGO</Text>
            </View>
            {firmadas.map(({ h, i }) => {
              const v = porIndice.get(i);
              const mala = v && !v.valida;
              return (
                <View key={i} style={[st.tr, { flexDirection: 'column' }]} wrap={false}>
                  <View style={{ flexDirection: 'row' }}>
                    {/* Nombre arriba y cargo debajo: sin cortes a mitad de palabra. */}
                    <View style={[st.td, { width: '47%', paddingBottom: 0 }]}>
                      <Text style={st.b}>{h.firma.firmante_nombre}</Text>
                      <Text style={st.chico}>{h.firma.cargo}{h.firma.firmante_dni ? ` · DNI ${h.firma.firmante_dni}` : ''}</Text>
                    </View>
                    <Text style={[st.td, { width: '24%', paddingBottom: 0 }]}>
                      {accionTexto(h)} <Text style={st.chico}>· {fechaCorta(h.firma.fecha)}</Text>
                    </Text>
                    <Text style={[st.td, { width: '15%', paddingBottom: 0 }, mala ? st.mal : st.ok]}>{mala ? 'NO VÁLIDA' : v?.valida ? 'VERIFICADA' : 'FIRMADA'}</Text>
                    <Text style={[st.td, st.mono, { width: '14%', paddingBottom: 0 }]}>{h.firma.codigo}</Text>
                  </View>
                  {h.observaciones
                    ? <Text style={[st.td, st.chico, { paddingTop: 0 }]}>“{h.observaciones}”</Text>
                    : <View style={{ height: 2.5 }} />}
                </View>
              );
            })}
          </View>
        )}

        {/* Una sola linea: rotulo, codigo y estado. */}
        <View style={st.verif} wrap={false}>
          <Text>
            <Text style={st.k}>CÓDIGO DE VERIFICACIÓN   </Text>
            <Text style={st.codigo}>{codigo || 'NO DISPONIBLE'}</Text>
          </Text>
          <Text style={[!verificacion || (firmadas.length && !verificacion.valida) ? st.mal : st.ok, { marginLeft: 'auto', fontSize: 7.5 }]}>
            {!verificacion
              ? 'SIN VERIFICAR'
              : firmadas.length === 0
                ? 'EN TRÁMITE · SIN FIRMAS'
                : verificacion.valida ? 'CONTENIDO ÍNTEGRO · FIRMAS VÁLIDAS' : 'FIRMAS NO VÁLIDAS'}
          </Text>
        </View>
        <Text style={[st.chico, { fontSize: 7, marginTop: 3 }]}>
          Contraste en Roles de Servicio &gt; Solicitudes &gt; N° {id} &gt; "Verificar firmas": el código debe coincidir.
        </Text>

        <Text style={st.pie} fixed>
          Documento firmado electrónicamente (Ley N.° 27269). Cada firma lleva la huella SHA-256 del contenido, se encadena con la anterior y tiene sello del servidor.
          {verificacion?.hash_contenido ? ` SHA-256: ${verificacion.hash_contenido}.` : ''} Generado el {fechaHora(new Date().toISOString())}.
        </Text>
        {/* Invisible: informa cuantas hojas salieron para reintentar mas compacto. */}
        {onPaginas && <Text fixed style={{ position: 'absolute', fontSize: 1, color: '#ffffff' }} render={({ totalPages }) => { onPaginas(totalPages); return ' '; }} />}
      </Page>
    </Document>
  );
};

/** Genera la solicitud en UNA hoja A4: prueba del nivel mas holgado al mas compacto. */
export const generarSolicitudPDF = async (sol, verificacion) => {
  let blob;
  for (const nivel of NIVELES) {
    let paginas = 1;
    blob = await pdf(<Solicitud sol={sol} verificacion={verificacion} nivel={nivel} onPaginas={n => { paginas = n; }} />).toBlob();
    if (paginas <= 1) break;
  }
  return blob;
};

/** Genera y descarga la solicitud en PDF. */
export const descargarConstancia = async (sol, verificacion) => {
  const blob = await generarSolicitudPDF(sol, verificacion);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `SOLICITUD_${String(sol.id).toUpperCase()}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
};

export default Solicitud;
