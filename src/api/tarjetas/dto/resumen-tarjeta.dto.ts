import { ApiProperty } from '@nestjs/swagger';
import { Matches } from 'class-validator';
import { TarjetaErrorMensaje } from '../messages/tarjetas.messages';

/** Período del resumen a generar (FR-15.3). */
export class CrearResumenTarjetaDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, {
    message: TarjetaErrorMensaje.PERIOD_INVALID,
  })
  @ApiProperty({ example: '2027-01', description: 'AAAA-MM' })
  periodo: string;
}
