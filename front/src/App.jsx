// src/App.jsx
// OCR - Roles de Servicio PNP
// Sistema independiente con Google Sheets
//
// Cada ruta se descarga por separado: quien abre el parte diario publico no
// descarga el sistema completo, y quien entra al sistema no descarga el
// generador de PDF hasta que lo usa.

import React, { Suspense } from 'react';
import { diferido } from './components/ui/Diferido';
import PantallaCarga from './components/ui/PantallaCarga';

const PanelOCR = diferido(() => import('./pages/PanelOCR'));
const RolServicioPublico = diferido(() => import('./pages/RolServicioPublico'));


function App() {
  // Ruta PUBLICA: /?documento=rol — espejo del ROL DE SERVICIO sin login
  const esRolPublico =
    new URLSearchParams(window.location.search).get('documento') === 'rol';

  return (
    <div className="min-h-screen bg-gray-50">
      <Suspense fallback={<PantallaCarga />}>
        {esRolPublico ? <RolServicioPublico /> : <PanelOCR />}
      </Suspense>
    </div>
  );
}

export default App;
