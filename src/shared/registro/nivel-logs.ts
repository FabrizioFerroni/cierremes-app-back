export type NivelLogs = 'off' | 'auth' | 'todo';

export const NIVELES_LOGS: NivelLogs[] = ['off', 'auth', 'todo'];

const DESARROLLO = ['dev', 'development'];
const PRODUCCION = ['prod', 'production'];

const esProduccion = () => PRODUCCION.includes(process.env.NODE_ENV);

/**
 * Qué se registra, leído en cada llamada (no al compilar):
 * - off: nada.
 * - auth: solo eventos de autenticación y rechazos de cifrado.
 * - todo: eventos y una línea por petición HTTP.
 * Sin LOG_LEVEL solo se activa en desarrollo. En producción "todo" baja a
 * "auth": nunca hay log de peticiones.
 */
export function nivelLogs(): NivelLogs {
  const pedido = process.env.LOG_LEVEL?.trim().toLowerCase() as NivelLogs;
  const nivel = NIVELES_LOGS.includes(pedido)
    ? pedido
    : DESARROLLO.includes(process.env.NODE_ENV)
      ? 'todo'
      : 'off';
  return nivel === 'todo' && esProduccion() ? 'auth' : nivel;
}

export const peticionesActivas = () => nivelLogs() === 'todo';

/** El id de usuario es un dato personal: solo fuera de producción. */
export const incluirUsuario = () => !esProduccion();

/**
 * Eventos de datos (altas, bajas, listados, caché) y peticiones: solo con
 * "todo", que en producción no existe. Los rechazos y la auth usan "auth".
 */
export const datosActivos = () => nivelLogs() === 'todo';
