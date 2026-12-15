// src/components/ui/PantallaCarga.jsx
// Pantalla de carga UNICA del sistema: logo del hospital en fondo blanco.
// Usa las clases .carga* definidas en index.html (la misma pantalla que se ve
// antes de descargar la app), asi entre el login y la vista principal se ve
// una sola carga continua y solo cambia el texto de abajo. Antes habia cinco
// pantallas distintas (spinner gris, fondo verde...) que parpadeaban.
import React from 'react';

const PantallaCarga = ({ mensaje = '' }) => (
  <div className="carga" role="status" aria-live="polite" aria-label={mensaje || 'Cargando'}>
    <img className="carga-logo" src="/images/escudo-carga.webp" alt="" width="97" height="120" />
    <p className="carga-titulo">Roles de Servicio</p>
    <p className="carga-sub">Sanidad PNP</p>
    <div className="carga-barra"><span /></div>
    <p className="carga-mensaje">{mensaje}</p>
  </div>
);

export default PantallaCarga;
