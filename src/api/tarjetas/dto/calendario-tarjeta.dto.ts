import { ApiProperty } from '@nestjs/swagger';
import { IsISO8601, Matches } from 'class-validator';

/** Cierre y vencimiento de un mes de la tarjeta; no altera los demás meses. */
export class CalendarioTarjetaDto {
  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @ApiProperty({ example: '2027-02-26' })
  fecha_cierre: string;

  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @ApiProperty({ example: '2027-03-08' })
  fecha_vencimiento: string;
}
