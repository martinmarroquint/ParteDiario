// src/components/ocr/ConstanciaSolicitudPDF.jsx
// Constancia en PDF de una solicitud de cambio de turno con sus firmas
// electronicas (quien, cargo, fecha, metodo, codigo) y el resultado de la
// verificacion del servidor. Se genera solo al pulsar el boton (carga diferida).
import '../../utils/polyfillPdf';
import React from 'react';
import { Document, Page, Text, View, StyleSheet, pdf } from '@react-pdf/renderer';
import { MESES } from './constantes';

const VERDE = '#1F6F43';

const s = StyleSheet.create({
  page: { padding: 32, fontSize: 9, fontFamily: 'Helvetica', color: '#1e293b' },
  titulo: { fontSize: 13, fontFamily: 'Helvetica-Bold', color: VERDE },
  sub: { fontSize: 8.5, color: '#64748b', marginTop: 2 },
  seccion: { marginTop: 14, fontSize: 9.5, fontFamily: 'Helvetica-Bold', color: VERDE, marginBottom: 4 },
  fila: { flexDirection: 'row', marginBottom: 2 },
  k: { width: 110, color: '#64748b' },
  v: { flex: 1 },
  tabla: { borderWidth: 0.5, borderColor: '#cbd5e1' },
  th: { flexDirection: 'row', backgroundColor: '#f1f5f9', borderBottomWidth: 0.5, borderColor: '#cbd5e1' },
  tr: { flexDirection: 'row', borderBottomWidth: 0.5, borderColor: '#e2e8f0' },
  td: { padding: 4 },
  mono: { fontFamily: 'Courier', fontSize: 7.5 },
  ok: { color: '#047857', fontFamily: 'Helvetica-Bold' },
  mal: { color: '#b91c1c', fontFamily: 'Helvetica-Bold' },
  pie: { position: 'absolute', bottom: 22, left: 32, right: 32, fontSize: 7, color: '#94a3b8' },
});

const fecha = (iso) => {
  if (!iso) return '-';
  const f = new Date(iso);
  return isNaN(f.getTime()) ? iso : f.toLocaleString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

const accionTexto = (h) => {
  if (h.registro) return 'Registró en el rol';
  if (h.devolucion_tecnica) return 'Devolvió (problema técnico)';
  if (h.nivel === 0) return h.accion === 'APROBADO' ? 'Aceptó el intercambio' : 'No aceptó';
  return h.accion === 'APROBADO' ? 'Aprobó' : 'Denegó';
};

const Constancia = ({ sol, verificacion }) => {
  const porIndice = new Map((verificacion?.firmas || []).map(f => [f.indice, f]));
  const firmadas = (sol.historial || []).map((h, i) => ({ h, i })).filter(x => x.h.firma);
  return (
    <Document title={`Constancia solicitud ${sol.id}`}>
      <Page size="A4" style={s.page}>
        <Text style={s.titulo}>Constancia de solicitud de cambio de turno</Text>
        <Text style={s.sub}>Hospital Regional Policial Arequipa · Código de solicitud {String(sol.id).toUpperCase()}</Text>

        <Text style={s.seccion}>Datos de la solicitud</Text>
        {[
          ['Solicitante', sol.solicitante_nombre],
          ['Área', sol.area_solicitante],
          ['Tipo', sol.tipo_cambio],
          ['Periodo', `${MESES[(sol.mes || 1) - 1]} ${sol.anio}`],
          ['Registrada', fecha(sol.fecha_solicitud)],
          ['Estado', sol.estado],
          ['Motivo', sol.motivo],
        ].map(([k, v]) => (
          <View key={k} style={s.fila}><Text style={s.k}>{k}</Text><Text style={s.v}>{v || '-'}</Text></View>
        ))}

        <Text style={s.seccion}>Cambios solicitados</Text>
        {(sol.participantes || []).map((p, i) => (
          <View key={i} style={s.fila}>
            <Text style={s.k}>{p.nombre}</Text>
            <Text style={s.v}>{(p.cambios || []).map(c => `Día ${c.dia}: ${c.turno_actual || 'S/T'} → ${c.turno_nuevo}`).join('   ')}</Text>
          </View>
        ))}

        <Text style={s.seccion}>Firmas electrónicas</Text>
        {firmadas.length === 0 ? <Text>Sin firmas registradas.</Text> : (
          <View style={s.tabla}>
            <View style={s.th}>
              <Text style={[s.td, { width: '27%' }]}>Firmante / cargo</Text>
              <Text style={[s.td, { width: '19%' }]}>Decisión</Text>
              <Text style={[s.td, { width: '17%' }]}>Fecha</Text>
              <Text style={[s.td, { width: '13%' }]}>Método</Text>
              <Text style={[s.td, { width: '14%' }]}>Código</Text>
              <Text style={[s.td, { width: '10%' }]}>Verif.</Text>
            </View>
            {firmadas.map(({ h, i }) => {
              const v = porIndice.get(i);
              return (
                <View key={i} style={s.tr} wrap={false}>
                  <View style={[s.td, { width: '27%' }]}>
                    <Text>{h.firma.firmante_nombre}</Text>
                    <Text style={{ color: '#64748b', fontSize: 7.5 }}>{h.firma.cargo}{h.firma.firmante_dni ? ` · DNI ${h.firma.firmante_dni}` : ''}</Text>
                  </View>
                  <View style={[s.td, { width: '19%' }]}>
                    <Text>{accionTexto(h)}</Text>
                    {h.observaciones ? <Text style={{ color: '#64748b', fontSize: 7.5 }}>“{h.observaciones}”</Text> : null}
                  </View>
                  <Text style={[s.td, { width: '17%' }]}>{fecha(h.firma.fecha)}</Text>
                  <Text style={[s.td, { width: '13%' }]}>{h.firma.metodo === 'contraseña' ? 'Contraseña' : 'Sesión'}</Text>
                  <Text style={[s.td, s.mono, { width: '14%' }]}>{h.firma.codigo}</Text>
                  <Text style={[s.td, { width: '10%' }, v ? (v.valida ? s.ok : s.mal) : {}]}>{v ? (v.valida ? 'Válida' : 'NO válida') : '-'}</Text>
                </View>
              );
            })}
          </View>
        )}

        <Text style={s.seccion}>Verificación</Text>
        <Text>
          {verificacion
            ? (verificacion.valida
              ? 'Todas las firmas son válidas: el contenido no fue modificado y la cadena de firmas está completa.'
              : 'ATENCIÓN: alguna firma no es válida (contenido modificado, firma alterada o cadena incompleta).')
            : 'No se pudo verificar con el servidor al generar esta constancia.'}
        </Text>
        {verificacion?.hash_contenido && (
          <Text style={[s.mono, { marginTop: 4 }]}>Huella del contenido (SHA-256): {verificacion.hash_contenido}</Text>
        )}

        <Text style={s.pie} fixed>
          Firma electrónica (Ley N.° 27269): cada firma incluye la huella SHA-256 del contenido, se encadena con la anterior y lleva
          un sello del servidor. Para verificarla: Bandeja de solicitudes → solicitud {String(sol.id).toUpperCase()} → "Verificar firmas".
          Generado el {fecha(new Date().toISOString())}.
        </Text>
      </Page>
    </Document>
  );
};

/** Genera y descarga la constancia. */
export const descargarConstancia = async (sol, verificacion) => {
  const blob = await pdf(<Constancia sol={sol} verificacion={verificacion} />).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `CONSTANCIA_SOLICITUD_${String(sol.id).toUpperCase()}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
};

export default Constancia;
