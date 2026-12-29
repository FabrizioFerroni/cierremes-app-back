export const MONEDAS_COMPRA = ['ARS', 'USD'] as const;
export type MonedaCompra = (typeof MONEDAS_COMPRA)[number];

/** Estados de una cuota de tarjeta tal como los guarda la base. */
export type EstadoCuota = 'pendiente' | 'pagada' | 'anulada';
