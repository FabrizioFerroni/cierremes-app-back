import { ApiProperty } from '@nestjs/swagger';
import { IsDateString, Matches, Validate } from 'class-validator';
import { MultimonedaErrorMensaje } from '../messages/multimoneda.message';
import {
  MonedaDistinta,
  ValorTipoCambio,
} from '../validations/tipo-cambio.validators';

const ISO_MONEDA = /^[A-Z]{3}$/;

export class CreateTipoCambioDto {
  @Matches(ISO_MONEDA, { message: MultimonedaErrorMensaje.MONEDA })
  @ApiProperty({ example: 'USD' })
  moneda_origen: string;

  @Matches(ISO_MONEDA, { message: MultimonedaErrorMensaje.MONEDA })
  @Validate(MonedaDistinta)
  @ApiProperty({ example: 'ARS' })
  moneda_destino: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: MultimonedaErrorMensaje.FECHA })
  @IsDateString({ strict: true }, { message: MultimonedaErrorMensaje.FECHA })
  @ApiProperty({ example: '2026-06-10' })
  fecha: string;

  @Validate(ValorTipoCambio)
  @ApiProperty({ example: 1000 })
  valor: number;
}
