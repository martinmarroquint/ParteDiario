// src/utils/polyfillPdf.js
// @react-pdf/renderer necesita `Buffer` en el navegador para procesar imagenes
// (escudo). Antes se cargaba en main.jsx para TODOS; ahora solo lo importan
// los modulos que generan PDF, que se descargan cuando se usan.
import { Buffer } from 'buffer';

if (typeof window !== 'undefined' && !window.Buffer) {
  window.Buffer = Buffer;
}
