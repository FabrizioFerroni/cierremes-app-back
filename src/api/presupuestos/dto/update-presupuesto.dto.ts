import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsPositive, Max, Min } from 'class-validator';

/** Solo límite y umbral: la categoría y el mes no se cambian. */
export class EditarPresupuestoDto {
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @ApiProperty({ required: false })
  importe_limite?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(100)
  @ApiProperty({ required: false })
  umbral_aviso?: number;
}
