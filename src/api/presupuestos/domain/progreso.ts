/** Reglas puras de presupuestos (FR-07). */

export const UMBRAL_POR_DEFECTO = 80;

export type EstadoPresupuesto = 'normal' | 'cerca_del_limite' | 'excedido';

export type EntradaProgreso = {
  importeLimite: number;
  importeGastado: number;
  umbralAviso: number;
};

export type Progreso = {
  porcentajeUsado: number;
  importeRestante: number;
  estado: EstadoPresupuesto;
};

const redondear = (n: number): number => Math.round(n * 100) / 100;

/**
 * Excedido solo si el gasto supera el límite: el 100% exacto queda en
 * cerca_del_limite con restante 0.
 */
export function calcularProgreso(e: EntradaProgreso): Progreso {
  const { importeLimite, importeGastado, umbralAviso } = e;
  const estado: EstadoPresupuesto =
    importeGastado > importeLimite
      ? 'excedido'
      : importeGastado * 100 >= importeLimite * umbralAviso
        ? 'cerca_del_limite'
        : 'normal';
  return {
    porcentajeUsado: redondear((importeGastado * 100) / importeLimite),
    importeRestante: redondear(importeLimite - importeGastado),
    estado,
  };
}

/** Primer día de un mes calendario real, 'YYYY-MM-01'. */
export function validarMesPresupuesto(mes: unknown): mes is string {
  if (typeof mes !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(mes);
  if (!m) return false;
  const mesNumero = Number(m[2]);
  return mesNumero >= 1 && mesNumero <= 12 && Number(m[3]) === 1;
}

/** Al copiar se replica el umbral del mes anterior; sin umbral, 80. */
export function umbralParaCopia(umbral: number | null | undefined): number {
  return umbral ?? UMBRAL_POR_DEFECTO;
}
