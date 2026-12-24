import { esFechaReal, partes } from './fechas';
import { Frecuencia } from './ocurrencias';

export const FRECUENCIAS: readonly Frecuencia[] = [
  'mensual',
  'semanal',
  'anual',
];
export const ESTADOS = ['activa', 'pausada'] as const;
export type EstadoRecurrente = (typeof ESTADOS)[number];

/** Estrecha un valor crudo (borde de entrada) a una frecuencia conocida. */
export const esFrecuencia = (valor: unknown): valor is Frecuencia =>
  FRECUENCIAS.some((f) => f === valor);

/** Mensual 1..31, semanal 1..7 (ISO), anual: el día de fecha_inicio. */
export function diaEjecucionValido(
  frecuencia: Frecuencia,
  dia: number,
  fechaInicio: string | undefined,
): boolean {
  if (!Number.isInteger(dia)) return false;
  if (frecuencia === 'semanal') return dia >= 1 && dia <= 7;
  if (frecuencia === 'mensual') return dia >= 1 && dia <= 31;
  return esFechaReal(fechaInicio) && partes(fechaInicio)[2] === dia;
}

/** fecha_fin ausente o >= fecha_inicio (si fecha_inicio no es válida, la juzga su propio campo). */
export const vigenciaValida = (
  inicio: string | undefined,
  fin: string | null | undefined,
): boolean =>
  fin === null ||
  fin === undefined ||
  !esFechaReal(inicio) ||
  (esFechaReal(fin) && fin >= inicio);
