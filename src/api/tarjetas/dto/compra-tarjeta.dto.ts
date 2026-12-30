import { ApiProperty } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsPositive,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { MONEDAS_COMPRA, MonedaCompra } from '../types/tarjeta.type';

/** Alta de una compra con tarjeta (FR-15): genera sus cuotas. */
export class CompraTarjetaDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/\S/)
  @ApiProperty()
  comercio: string;

  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @ApiProperty({ example: '2026-12-20', description: 'AAAA-MM-DD' })
  fecha: string;

  @IsUUID()
  @ApiProperty()
  categoria_id: string;

  @IsIn(MONEDAS_COMPRA)
  @ApiProperty({ enum: MONEDAS_COMPRA })
  moneda: MonedaCompra;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @ApiProperty({ example: 120000 })
  total: number;

  @IsInt()
  @Min(1)
  @Max(60)
  @ApiProperty({ example: 12, minimum: 1, maximum: 60 })
  cantidad_cuotas: number;
}
