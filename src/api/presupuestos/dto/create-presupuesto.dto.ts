import { ApiProperty } from '@nestjs/swagger';
import {
  IsNumber,
  IsOptional,
  IsPositive,
  IsUUID,
  Max,
  Min,
  Validate,
} from 'class-validator';
import { MesPresupuesto } from '../validations/mes.validators';

export class CrearPresupuestoDto {
  /** Omitido o null: presupuesto global del mes. */
  @IsOptional()
  @IsUUID('all', { message: 'categoria_id debe ser un UUID' })
  @ApiProperty({ required: false, nullable: true })
  categoria_id?: string | null;

  @Validate(MesPresupuesto)
  @ApiProperty({ example: '2026-06-01' })
  mes: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @ApiProperty()
  importe_limite: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(100)
  @ApiProperty({ required: false, default: 80 })
  umbral_aviso?: number;
}
