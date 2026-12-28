export type EstadoConversion = 'no_requiere' | 'convertido' | 'pendiente';

/** De dónde sale la moneda base propuesta. */
export type OrigenMonedaBase = 'pais' | 'defecto';

/** Cómo se obtuvo el tipo de cambio de un movimiento. */
export type OrigenTipoCambio = 'manual' | 'tabla';
