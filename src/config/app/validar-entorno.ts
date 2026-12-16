import { NIVELES_LOGS } from '@/shared/registro/nivel-logs';

const SECRETOS = ['SECRET_JWT', 'SECRET_JWT_REFRESH', 'SECRET_JWT_REGISTER'];

const VENCIMIENTOS = [
  'JWT_EXPIRES_IN',
  'JWT_REFRESH_EXPIRES_IN',
  'JWT_REGISTER_EXPIRES_IN',
  'JWT_RECOVERY_EXPIRES_IN',
];

/** Número y unidad obligatorios: "600" a secas se leería como milisegundos. */
const DURACION = /^[1-9]\d*[smhd]$/;

/** Corta el arranque si la configuración de JWT está incompleta. */
export function validarEntorno(entorno: Record<string, unknown>) {
  const faltan = SECRETOS.filter((nombre) => !entorno[nombre]);
  if (faltan.length) {
    throw new Error(`Falta configurar: ${faltan.join(', ')}`);
  }

  for (const nombre of VENCIMIENTOS) {
    const valor = entorno[nombre];
    if (valor && !DURACION.test(String(valor))) {
      throw new Error(`${nombre} debe ser como 90s, 10m, 1h o 7d`);
    }
  }

  const nivel = String(entorno.LOG_LEVEL ?? '')
    .trim()
    .toLowerCase();
  if (nivel && !NIVELES_LOGS.includes(nivel as never)) {
    throw new Error(
      `LOG_LEVEL debe ser ${NIVELES_LOGS.join(', ').replace(/, (\w+)$/, ' o $1')}`,
    );
  }

  return entorno;
}
