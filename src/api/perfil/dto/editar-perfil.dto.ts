import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PerfilErrorMensaje } from '../messages/perfil.message';
import { FORMATOS_FECHA, FormatoFecha } from '../types/formato-fecha.type';
import { SoloCampos } from '../validations/sin-campos-desconocidos.validator';

const CAMPOS = [
  'nombre',
  'apellido',
  'pais',
  'moneda_base',
  'zona_horaria',
  'formato_fecha',
  'dia_inicio_mes',
] as const;

export class EditarPerfilDto {
  @IsOptional()
  @IsString({ message: PerfilErrorMensaje.NOMBRE })
  @IsNotEmpty({ message: PerfilErrorMensaje.NOMBRE })
  @MaxLength(100, { message: PerfilErrorMensaje.NOMBRE })
  @ApiPropertyOptional({ example: 'Ana' })
  nombre?: string;

  @IsOptional()
  @IsString({ message: PerfilErrorMensaje.APELLIDO })
  @IsNotEmpty({ message: PerfilErrorMensaje.APELLIDO })
  @MaxLength(100, { message: PerfilErrorMensaje.APELLIDO })
  @ApiPropertyOptional({ example: 'Pérez' })
  apellido?: string;

  @IsOptional()
  @Matches(/^[A-Z]{2}$/, { message: PerfilErrorMensaje.PAIS })
  @ApiPropertyOptional({ example: 'AR' })
  pais?: string;

  @IsOptional()
  @Matches(/^[A-Z]{3}$/, { message: PerfilErrorMensaje.MONEDA })
  @ApiPropertyOptional({ example: 'ARS' })
  moneda_base?: string;

  @IsOptional()
  @IsString({ message: PerfilErrorMensaje.ZONA_HORARIA })
  @IsNotEmpty({ message: PerfilErrorMensaje.ZONA_HORARIA })
  @MaxLength(64, { message: PerfilErrorMensaje.ZONA_HORARIA })
  @ApiPropertyOptional({ example: 'America/Argentina/Buenos_Aires' })
  zona_horaria?: string;

  @IsOptional()
  @IsIn(FORMATOS_FECHA, { message: PerfilErrorMensaje.FORMATO_FECHA })
  @ApiPropertyOptional({ enum: FORMATOS_FECHA })
  formato_fecha?: FormatoFecha;

  @IsOptional()
  @IsInt({ message: PerfilErrorMensaje.DIA_INICIO })
  @Min(1, { message: PerfilErrorMensaje.DIA_INICIO })
  @Max(28, { message: PerfilErrorMensaje.DIA_INICIO })
  @ApiPropertyOptional({ example: 1 })
  dia_inicio_mes?: number;

  @SoloCampos(CAMPOS)
  readonly _forma?: never;
}
