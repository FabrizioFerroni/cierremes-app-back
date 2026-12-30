/** Cálculos de la vista mensual (FR-04). Período según el día de inicio de mes del perfil. */

export interface FilaResumen {
  tipo: string;
  estado: number;
  movimiento: number;
  transferenciaTipo?: string | null;
  /** Solo en ajustes de saldo (FR-16): aumentar o disminuir. */
  direccion?: string;
}

export interface Resumen {
  ingresosPagados: number;
  egresosPagados: number;
  neto: number;
  pendientes: number;
  /** Ajustes de saldo pagados del período, con signo; aparte de ingresos, egresos y neto. */
  ajustes: number;
}

const redondear = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const dos = (n: number) => String(n).padStart(2, '0');

/**
 * Período del mes AAAA-MM. Con día de inicio 1 (o sin día) es el mes calendario.
 * Con día de inicio D > 1 va del día D del mes anterior al día D − 1 del mes dado.
 */
export function periodoDelMes(
  mes: string,
  diaInicio = 1,
): { desde: string; hasta: string } {
  const [anio, numero] = mes.split('-').map(Number);
  if (diaInicio > 1) {
    return {
      desde: `${mesAnterior(mes)}-${dos(diaInicio)}`,
      hasta: `${mes}-${dos(diaInicio - 1)}`,
    };
  }
  const ultimo = new Date(Date.UTC(anio, numero, 0)).getUTCDate();
  return { desde: `${mes}-01`, hasta: `${mes}-${dos(ultimo)}` };
}

/** Día siguiente al fin del período (límite exclusivo), AAAA-MM-DD. */
export function limiteExclusivo(mes: string, diaInicio = 1): string {
  return diaInicio > 1 ? `${mes}-${dos(diaInicio)}` : `${mesSiguiente(mes)}-01`;
}

/** Primer día del mes siguiente (límite exclusivo) de un mes AAAA-MM. */
export function mesSiguiente(mes: string): string {
  const [anio, numero] = mes.split('-').map(Number);
  return numero === 12 ? `${anio + 1}-01` : `${anio}-${dos(numero + 1)}`;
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
  let ajustes = 0;
  for (const f of filas) {
    if (f.tipo === 'Ajuste') {
      // No son ingreso ni egreso ni pendiente: solo cuentan los pagados, con su signo.
      if (f.estado === 1) {
        ajustes += (f.direccion === 'aumentar' ? 1 : -1) * Number(f.movimiento);
      }
      continue;
    }
    if (f.transferenciaTipo === 'interna') continue;
    // El pago de una tarjeta no es un ingreso ni un egreso del mes.
    if (f.tipo === 'pago_tarjeta') continue;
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
    ajustes: redondear(ajustes),
  };
}
