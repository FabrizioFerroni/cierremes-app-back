export interface TotalesConsolidado {
  ingresos: number;
  egresos: number;
  pendientes: number;
}

/** Movimiento pagado tal como lo calcula la vista de consolidado. */
export interface FilaMovimientoConsolidado {
  id: string;
  tipo: string;
  moneda: string;
  monedaBase: string;
  importe: number;
  tipoCambioGuardado: number | null;
  monedaBaseTc: string | null;
  tcAplicado: number | null;
  fechaTipoCambio: string | null;
  tipoCambioOrigen: string | null;
}

/** Transferencia interna con sus dos patas valuadas en moneda base. */
export interface FilaTransferenciaCambio {
  transferenciaId: string;
  monedaOrigen: string;
  importeOrigen: number;
  monedaDestino: string;
  importeDestino: number;
  valorBaseOrigen: number | null;
  valorBaseDestino: number | null;
  marca: string | null;
}

export interface MonedaBaseUsuario {
  monedaBase: string;
}
