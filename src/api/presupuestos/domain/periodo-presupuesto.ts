import {
  mesAnterior,
  mesSiguiente,
  periodoDelMes,
} from '@/api/movimientos/service/resumen-mensual';

/**
 * Período que cubre el presupuesto del mes (AAAA-MM-01). Con día de inicio D > 1
 * empieza el día D de ese mes y termina el día D − 1 del siguiente.
 */
export function periodoDePresupuesto(
  mes: string,
  diaInicio = 1,
): { desde: string; hasta: string } {
  const aaaaMm = mes.slice(0, 7);
  return diaInicio > 1
    ? periodoDelMes(mesSiguiente(aaaaMm), diaInicio)
    : periodoDelMes(aaaaMm, 1);
}

/** Mes (AAAA-MM-01) del presupuesto vigente en la fecha `hoy` (AAAA-MM-DD). */
export function mesPresupuestoPorDefecto(hoy: string, diaInicio = 1): string {
  const aaaaMm = hoy.slice(0, 7);
  const dia = Number(hoy.slice(8, 10));
  const mes = diaInicio > 1 && dia < diaInicio ? mesAnterior(aaaaMm) : aaaaMm;
  return `${mes}-01`;
}
