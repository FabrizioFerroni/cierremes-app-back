import { ApiProperty } from '@nestjs/swagger';
import {
  IsIn,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsPositive,
  IsString,
  IsUUID,
  Matches,
} from 'class-validator';
import { MONEDAS_COMPRA, MonedaCompra } from '../types/tarjeta.type';

/** Alta de una suscripción mensual con tarjeta (FR-15.2). */
export class SuscripcionTarjetaDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/\S/)
  @ApiProperty({ example: 'Streaming' })
  concepto: string;

  @IsUUID()
  @ApiProperty()
  categoria_id: string;

  @IsIn(MONEDAS_COMPRA)
  @ApiProperty({ enum: MONEDAS_COMPRA })
  moneda: MonedaCompra;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @ApiProperty({ example: 5000 })
  importe: number;

  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @ApiProperty({ example: '2026-12-10', description: 'AAAA-MM-DD' })
  fecha_inicio: string;
}
