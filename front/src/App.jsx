// src/App.jsx
// OCR - Roles de Servicio PNP
// Sistema independiente con Google Sheets
//
// Cada ruta se descarga por separado: quien abre el parte diario publico no
// descarga el sistema completo, y quien entra al sistema no descarga el
// generador de PDF hasta que lo usa.

import React, { Suspense } from 'react';
import { diferido } from './components/ui/Diferido';

const PanelOCR = diferido(() => import('./pages/PanelOCR'));
const RolServicioPublico = diferido(() => import('./pages/RolServicioPublico'));

const Cargando = () => (
  <div className="min-h-[100dvh] grid place-items-center bg-gray-50" role="status" aria-label="Cargando">
    <span className="w-10 h-10 rounded-full border-4 border-emerald-500/25 border-t-emerald-600 animate-spin" />
  </div>
);

function App() {
  // Ruta PUBLICA: /?documento=rol — espejo del ROL DE SERVICIO sin login
  const esRolPublico =
    new URLSearchParams(window.location.search).get('documento') === 'rol';

  return (
    <div className="min-h-screen bg-gray-50">
      <Suspense fallback={<Cargando />}>
        {esRolPublico ? <RolServicioPublico /> : <PanelOCR />}
      </Suspense>
    </div>
  );
}

export default App;
