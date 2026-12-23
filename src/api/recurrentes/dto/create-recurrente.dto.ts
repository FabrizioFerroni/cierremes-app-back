import { ApiProperty } from '@nestjs/swagger';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  MaxLength,
  Validate,
} from 'class-validator';
import { Tipos } from '@/shared/utils/enums/tipos.enum';
import { ESTADOS, FRECUENCIAS } from '../domain/plantilla';
import {
  DiaEjecucionPorFrecuencia,
  FechaReal,
  VigenciaRecurrente,
} from '../validations/plantilla.validators';
import { Frecuencia } from '../domain/ocurrencias';
import { EstadoRecurrente } from '../domain/plantilla';
import { Transform } from 'class-transformer';

export class CrearRecurrenteDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200, { message: 'concepto admite hasta 200 caracteres' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ApiProperty()
  concepto: string;

  @IsEnum(Tipos)
  @ApiProperty({ enum: Tipos })
  tipo: Tipos;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @ApiProperty()
  importe: number;

  @IsUUID('all', { message: 'categoria_id debe ser un UUID' })
  @ApiProperty()
  categoria_id: string;

  @IsUUID('all', { message: 'cuenta_id debe ser un UUID' })
  @ApiProperty()
  cuenta_id: string;

  @IsIn(FRECUENCIAS, {
    message: 'frecuencia debe ser mensual, semanal o anual',
  })
  @ApiProperty({ enum: FRECUENCIAS })
  frecuencia: Frecuencia;

  @IsInt({ message: 'dia_ejecucion debe ser un número entero' })
  @Validate(DiaEjecucionPorFrecuencia)
  @ApiProperty()
  dia_ejecucion: number;

  @Validate(FechaReal)
  @ApiProperty({ example: '2027-01-01' })
  fecha_inicio: string;

  @IsOptional()
  @Validate(FechaReal)
  @Validate(VigenciaRecurrente)
  @ApiProperty({ required: false, nullable: true })
  fecha_fin?: string | null;

  @IsOptional()
  @IsIn(ESTADOS, { message: 'estado debe ser activa o pausada' })
  @ApiProperty({ enum: ESTADOS, required: false })
  estado?: EstadoRecurrente;
}
