import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

// El polyfill de Buffer (para los PDF) vive en utils/polyfillPdf.js y lo
// importan solo los modulos que generan PDF (se cargan al usarlos).

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
