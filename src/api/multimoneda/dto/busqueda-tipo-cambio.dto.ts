import { IsOptional, Matches } from 'class-validator';
import { IsEnteroEnRango } from '@/shared/decorators/validators/is-entero-en-rango.decorator';
import {
  BUSQUEDA_LIMITE_MAXIMO,
  BUSQUEDA_PAGINA_MAXIMA,
  DefaultPageSize,
} from '@/shared/utils/constants/querying';
import { MultimonedaErrorMensaje } from '../messages/multimoneda.message';

const ISO_MONEDA = /^[A-Z]{3}$/;

export class BusquedaTipoCambioDto {
  @IsOptional()
  @Matches(ISO_MONEDA, { message: MultimonedaErrorMensaje.MONEDA })
  readonly moneda_origen?: string;

  @IsOptional()
  @Matches(ISO_MONEDA, { message: MultimonedaErrorMensaje.MONEDA })
  readonly moneda_destino?: string;

  @IsOptional()
  @IsEnteroEnRango(1, BUSQUEDA_PAGINA_MAXIMA)
  readonly page?: number = 1;

  @IsOptional()
  @IsEnteroEnRango(1, BUSQUEDA_LIMITE_MAXIMO)
  readonly limit?: number = DefaultPageSize.TIPO_CAMBIO;
}
