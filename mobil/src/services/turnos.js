// src/services/turnos.js
// Catalogo de turnos desde el backend (GET /roles/turnos), igual que la web.
// Actualiza TURNO_MAP en su lugar para que todas las pantallas lo vean; si el
// servidor no responde, queda el respaldo de constants/config.js.
import { apiClient } from './apiClient';
import { TURNOS, TURNO_MAP } from '../constants/config';

let cargado = false;

export async function cargarTurnosServidor() {
  if (cargado) return;
  try {
    const res = await apiClient.get('/roles/turnos');
    const lista = res?.turnos || [];
    if (!lista.length) return;
    const base = Object.fromEntries(TURNOS.map(t => [t.codigo, t]));
    for (const t of lista) {
      if (!t?.codigo) continue;
      const b = base[t.codigo];
      TURNO_MAP[t.codigo] = {
        codigo: t.codigo,
        nombre: t.nombre || b?.nombre || t.codigo,
        horas: Number(t.horas) || 0,
        color: t.color || b?.color || '#E2E8F0',
        texto: t.texto || b?.texto || '#2D3748',
      };
    }
    cargado = true;
  } catch {
    // Sin conexion o sin sesion: se reintenta en la proxima apertura.
  }
}
