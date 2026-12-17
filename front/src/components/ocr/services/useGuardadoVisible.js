// src/components/ocr/services/useGuardadoVisible.js
// ============================================================
// QUE MOSTRAR DEL GUARDADO (PC y movil)
// ------------------------------------------------------------
// La cola guarda cada toque en 1-3 s (Apps Script). Mostrar "Guardando N
// cambios..." con un spinner en CADA toque, y un rojo al primer reintento,
// hacia pensar al usuario que el sistema estaba lento o fallando, aunque todo
// se guardaba bien. Aqui se decide que vale la pena mostrar:
//  - 'oculto'    : lo normal. Se guarda en segundo plano sin avisar.
//  - 'guardando' : solo si lleva mas de RETARDO_GUARDANDO_MS sin confirmarse.
//  - 'guardado'  : breve confirmacion despues de un 'guardando' visible.
//  - 'error'     : solo si el servidor lleva RETARDO_ERROR_MS sin confirmar
//                  (un corte de 1-2 s se reintenta solo y no se muestra).
// Los cambios NUNCA se pierden: la cola los conserva y reintenta.
// ============================================================

import { useEffect, useRef, useState } from 'react';
import { colaGuardado } from './colaGuardado';

const RETARDO_GUARDANDO_MS = 3000;
const RETARDO_ERROR_MS = 10000;
const DURACION_GUARDADO_MS = 2000;

export function useGuardadoVisible() {
  const [fase, setFase] = useState('oculto');
  const [estado, setEstado] = useState(colaGuardado.estado);
  const [tic, setTic] = useState(0);   // fuerza una nueva revision al vencer un retardo
  const desdeOcupado = useRef(0);   // inicio del tramo con cambios sin confirmar
  const desdeError = useRef(0);     // inicio del tramo con error
  const faseRef = useRef('oculto');

  useEffect(() => colaGuardado.suscribir(setEstado), []);

  useEffect(() => {
    const cambiar = (f) => { faseRef.current = f; setFase(f); };
    const ocupado = estado.pendientes > 0 || estado.enviando;
    const conError = !!estado.error && estado.pendientes > 0;
    const ahora = Date.now();

    if (!ocupado) {
      desdeOcupado.current = 0; desdeError.current = 0;
      if (faseRef.current === 'guardando' || faseRef.current === 'error') cambiar('guardado');
      if (faseRef.current === 'guardado') {
        const t = setTimeout(() => cambiar('oculto'), DURACION_GUARDADO_MS);
        return () => clearTimeout(t);
      }
      return undefined;
    }

    // Hay cambios por confirmar: el "Guardado" anterior ya no aplica.
    if (faseRef.current === 'guardado') cambiar('oculto');
    if (!desdeOcupado.current) desdeOcupado.current = ahora;
    if (conError) { if (!desdeError.current) desdeError.current = ahora; } else desdeError.current = 0;

    if (conError && ahora - desdeError.current >= RETARDO_ERROR_MS) { cambiar('error'); return undefined; }

    // Mas de RETARDO_GUARDANDO_MS sin confirmar (o volvio la conexion tras un
    // error y aun quedan cambios en camino): se muestra "Guardando".
    const lento = ahora - desdeOcupado.current >= RETARDO_GUARDANDO_MS;
    if ((lento || faseRef.current === 'error') && faseRef.current !== 'guardando') cambiar('guardando');

    // Revisar de nuevo cuando venza el proximo retardo.
    const proximos = [];
    if (!lento) proximos.push(desdeOcupado.current + RETARDO_GUARDANDO_MS);
    if (conError) proximos.push(desdeError.current + RETARDO_ERROR_MS);
    if (!proximos.length) return undefined;
    const t = setTimeout(() => setTic(n => n + 1), Math.max(Math.min(...proximos) - ahora, 50));
    return () => clearTimeout(t);
  }, [estado, tic]);

  return { fase, pendientes: estado.pendientes, error: estado.error };
}

export default useGuardadoVisible;
