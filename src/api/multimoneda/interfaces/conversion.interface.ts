import { EstadoConversion, OrigenMonedaBase } from '../types/conversion.type';

/** Tipo de cambio guardado en el movimiento y la moneda base contra la que se cotizó. */
export interface TipoCambioGuardado {
  valor: number;
  monedaBaseTc: string;
}

/** Último tipo de cambio de la tabla diaria aplicable a la fecha del movimiento. */
export interface TipoCambioTabla {
  valor: number;
}

export interface EntradaConversion {
  importe: number;
  moneda: string;
  monedaBase: string;
  tipoCambioGuardado: TipoCambioGuardado | null;
  tcTabla: TipoCambioTabla | null;
}

export interface ResultadoConversion {
  tcAplicado: number | null;
  estado: EstadoConversion;
  importeBase: number | null;
}

export interface ValorBase {
  importeBase: number | null;
}

export interface PropuestaMonedaBase {
  monedaBase: string;
  origen: OrigenMonedaBase;
}
