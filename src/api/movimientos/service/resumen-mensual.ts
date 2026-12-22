/** Cálculos de la vista mensual (FR-04). Período: mes calendario desde el día 1. */

export interface FilaResumen {
  tipo: string;
  estado: number;
  movimiento: number;
  transferenciaTipo?: string | null;
}

export interface Resumen {
  ingresosPagados: number;
  egresosPagados: number;
  neto: number;
  pendientes: number;
}

const redondear = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Del día 1 al último día del mes AAAA-MM. */
export function periodoDelMes(mes: string): { desde: string; hasta: string } {
  const [anio, numero] = mes.split('-').map(Number);
  const ultimo = new Date(Date.UTC(anio, numero, 0)).getUTCDate();
  return {
    desde: `${mes}-01`,
    hasta: `${mes}-${String(ultimo).padStart(2, '0')}`,
  };
}

/** Primer día del mes siguiente (límite exclusivo) de un mes AAAA-MM. */
export function mesSiguiente(mes: string): string {
  const [anio, numero] = mes.split('-').map(Number);
  return numero === 12
    ? `${anio + 1}-01`
    : `${anio}-${String(numero + 1).padStart(2, '0')}`;
}

/** Mes AAAA-MM anterior al dado. */
export function mesAnterior(mes: string): string {
  const [anio, numero] = mes.split('-').map(Number);
  return numero === 1
    ? `${anio - 1}-12`
    : `${anio}-${String(numero - 1).padStart(2, '0')}`;
}

/** (actual − anterior) / |anterior| × 100, a 2 decimales; null si la base es 0. */
export function variacionPorcentual(
  actual: number,
  anterior: number,
): number | null {
  if (!anterior) return null;
  return redondear(((actual - anterior) / Math.abs(anterior)) * 100);
}

/**
 * Totales del mes. Las transferencias internas quedan fuera; las externas
 * cuentan como egreso. `pendientes` es el neto (con signo) de los no pagados.
 */
export function calcularResumen(filas: FilaResumen[]): Resumen {
  let ingresos = 0;
  let egresos = 0;
  let pendientes = 0;
  for (const f of filas) {
    if (f.transferenciaTipo === 'interna') continue;
    const importe = Number(f.movimiento);
    const signo = f.tipo === 'Ingreso' ? 1 : -1;
    if (f.estado === 1) {
      if (signo === 1) ingresos += importe;
      else egresos += importe;
    } else {
      pendientes += signo * importe;
    }
  }
  return {
    ingresosPagados: redondear(ingresos),
    egresosPagados: redondear(egresos),
    neto: redondear(ingresos - egresos),
    pendientes: redondear(pendientes),
  };
}
