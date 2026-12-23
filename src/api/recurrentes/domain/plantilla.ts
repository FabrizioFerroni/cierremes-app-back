import { esFechaReal, partes } from './fechas';
import { Frecuencia } from './ocurrencias';

export const FRECUENCIAS: readonly Frecuencia[] = [
  'mensual',
  'semanal',
  'anual',
];
export const ESTADOS = ['activa', 'pausada'] as const;
export type EstadoRecurrente = (typeof ESTADOS)[number];

/** Mensual 1..31, semanal 1..7 (ISO), anual: el día de fecha_inicio. */
export function diaEjecucionValido(
  frecuencia: unknown,
  dia: unknown,
  fechaInicio: unknown,
): boolean {
  if (!Number.isInteger(dia)) return false;
  const n = dia as number;
  if (frecuencia === 'semanal') return n >= 1 && n <= 7;
  if (frecuencia === 'mensual') return n >= 1 && n <= 31;
  if (frecuencia === 'anual') {
    return esFechaReal(fechaInicio) && partes(fechaInicio)[2] === n;
  }
  return false;
}

/** fecha_fin ausente o >= fecha_inicio (si fecha_inicio no es válida, la juzga su propio campo). */
export const vigenciaValida = (inicio: unknown, fin: unknown): boolean =>
  fin === null ||
  fin === undefined ||
  !esFechaReal(inicio) ||
  (esFechaReal(fin) && fin >= inicio);
