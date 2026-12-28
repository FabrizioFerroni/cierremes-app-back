import { BadRequestException } from '@nestjs/common';
import { DateUtils } from 'typeorm/util/DateUtils';
import { MovimientoErrorMensaje } from '../messages/movimientos.messages';
import { OrigenTipoCambio } from '../entity/movimientos.entity';
import { TransaccionMovimientos } from '../repository/movimientos.unit-of-work';

export interface PedidoTipoCambio {
  moneda: string;
  fecha: Date | string;
  tipoCambio?: number;
  usarTabla?: boolean;
}

/** Bloque de columnas del tipo de cambio: se guardan juntas o ninguna. */
export interface BloqueTipoCambio {
  tipoCambio: number | null;
  fechaTipoCambio: string | null;
  monedaBaseTc: string | null;
  tipoCambioOrigen: OrigenTipoCambio | null;
}

export const SIN_TIPO_CAMBIO: BloqueTipoCambio = {
  tipoCambio: null,
  fechaTipoCambio: null,
  monedaBaseTc: null,
  tipoCambioOrigen: null,
};

/** 'AAAA-MM-DD' con el mismo criterio con que se guarda la fecha del movimiento. */
export const fechaComoTexto = (fecha: Date | string): string =>
  DateUtils.mixedDateToDateString(fecha);

/**
 * Tipo de cambio manual o copiado de la tabla diaria (queda congelado en el
 * movimiento). null si no se pidió ninguno: el movimiento queda pendiente.
 */
export async function resolverTipoCambio(
  tx: TransaccionMovimientos,
  usuarioId: string,
  pedido: PedidoTipoCambio,
): Promise<BloqueTipoCambio | null> {
  const manual = pedido.tipoCambio !== undefined;
  if (manual && pedido.usarTabla) {
    throw new BadRequestException(MovimientoErrorMensaje.TIPO_CAMBIO_DOBLE);
  }
  if (!manual && !pedido.usarTabla) return null;

  const monedaBase = await tx.monedaBaseDe(usuarioId);
  const fecha = fechaComoTexto(pedido.fecha);
  if (pedido.moneda === monedaBase) {
    throw new BadRequestException(
      MovimientoErrorMensaje.TIPO_CAMBIO_EN_MONEDA_BASE,
    );
  }
  if (manual) {
    return {
      tipoCambio: pedido.tipoCambio,
      fechaTipoCambio: fecha,
      monedaBaseTc: monedaBase,
      tipoCambioOrigen: 'manual',
    };
  }
  const tabla = await tx.tipoCambioDeTabla(
    usuarioId,
    pedido.moneda,
    monedaBase,
    fecha,
  );
  if (!tabla) {
    throw new BadRequestException(MovimientoErrorMensaje.TIPO_CAMBIO_SIN_TABLA);
  }
  return {
    tipoCambio: tabla.valor,
    fechaTipoCambio: tabla.fecha,
    monedaBaseTc: monedaBase,
    tipoCambioOrigen: 'tabla',
  };
}
