import { Expose } from 'class-transformer';
import {
  EstadoConversion,
  OrigenMonedaBase,
} from '../../types/conversion.type';

export class ResponseTipoCambioDto {
  @Expose()
  id: string;

  @Expose()
  monedaOrigen: string;

  @Expose()
  monedaDestino: string;

  @Expose()
  fecha: string;

  @Expose()
  valor: number;
}

export class ResponseMonedaBasePropuestaDto {
  @Expose()
  monedaBase: string;

  @Expose()
  origen: OrigenMonedaBase;
}

export class ResponseConsolidadoDto {
  @Expose()
  monedaBase: string;

  @Expose()
  ingresos: number;

  @Expose()
  egresos: number;

  @Expose()
  saldo: number;

  /** Movimientos pagados sin tipo de cambio: no suman al total. */
  @Expose()
  pendientes: number;
}

export class ResponseMovimientoConsolidadoDto {
  @Expose()
  id: string;

  @Expose()
  tipo: string;

  @Expose()
  moneda: string;

  @Expose()
  importeOriginal: number;

  @Expose()
  tipoCambioAplicado: number | null;

  @Expose()
  fechaTipoCambio: string | null;

  @Expose()
  tipoCambioOrigen: string | null;

  @Expose()
  importeBase: number | null;

  @Expose()
  estadoConversion: EstadoConversion;
}

export class ResponseTransferenciaCambioDto {
  @Expose()
  transferenciaId: string;

  @Expose()
  monedaOrigen: string;

  @Expose()
  importeOrigen: number;

  @Expose()
  monedaDestino: string;

  @Expose()
  importeDestino: number;

  @Expose()
  valorBaseOrigen: number | null;

  @Expose()
  valorBaseDestino: number | null;

  /** Pérdida (positiva) o ganancia (negativa) por conversión; null si falta algún TC. */
  @Expose()
  diferenciaCambio: number | null;

  @Expose()
  marca: string | null;

  @Expose()
  estadoConversion: EstadoConversion;
}
