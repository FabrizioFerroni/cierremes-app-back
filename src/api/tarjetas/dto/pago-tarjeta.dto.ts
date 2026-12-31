import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsPositive,
  IsUUID,
  Matches,
} from 'class-validator';
import { MONEDAS_COMPRA, MonedaCompra } from '../types/tarjeta.type';

/** Pago total o parcial de un resumen de tarjeta (FR-15.3). */
export class PagoTarjetaDto {
  @IsUUID()
  @ApiProperty()
  cuenta_origen_id: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @ApiProperty({
    example: 1200,
    description: 'Importe que cancela deuda, en la moneda indicada',
  })
  importe: number;

  @IsIn(MONEDAS_COMPRA)
  @ApiProperty({
    enum: MONEDAS_COMPRA,
    description: 'Moneda de la deuda que se cancela',
  })
  moneda: MonedaCompra;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 8 })
  @IsPositive()
  @ApiPropertyOptional({
    example: 1200,
    description:
      'Solo si la cuenta de origen es ARS y el pago es en USD (pesos por dólar)',
  })
  tipo_cambio?: number;

  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @ApiProperty({ example: '2026-12-28', description: 'AAAA-MM-DD, no futura' })
  fecha: string;
}
