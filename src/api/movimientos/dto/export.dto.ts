import { ApiProperty } from '@nestjs/swagger';
import { IsISO8601, IsOptional, Matches } from 'class-validator';

const SOLO_FECHA = /^\d{4}-\d{2}-\d{2}$/;

export class ExportarMovimientosDto {
  @IsOptional()
  @Matches(SOLO_FECHA, { message: 'desde debe tener formato AAAA-MM-DD' })
  @IsISO8601({ strict: true }, { message: 'desde no es una fecha válida' })
  @ApiProperty({ required: false, example: '2026-11-01' })
  desde?: string;

  @IsOptional()
  @Matches(SOLO_FECHA, { message: 'hasta debe tener formato AAAA-MM-DD' })
  @IsISO8601({ strict: true }, { message: 'hasta no es una fecha válida' })
  @ApiProperty({ required: false, example: '2026-11-30' })
  hasta?: string;
}

export class TotalMesDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, {
    message: 'mes debe tener formato AAAA-MM',
  })
  @ApiProperty({ example: '2026-11' })
  mes: string;
}
