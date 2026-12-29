import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { TipoCuenta } from '@/api/cuentas/utils/cuentas.enum';
import { PerfilErrorMensaje } from '../messages/perfil.message';
import { FORMATOS_FECHA, FormatoFecha } from '../types/formato-fecha.type';
import { SoloCampos } from '../validations/sin-campos-desconocidos.validator';

const CAMPOS_CUENTA = ['nombre', 'saldo', 'moneda', 'tipo'] as const;
const CAMPOS = [
  'cuenta',
  'moneda_base',
  'zona_horaria',
  'formato_fecha',
  'dia_inicio_mes',
] as const;

/** Primera cuenta del usuario, con su moneda. */
export class CuentaInicialDto {
  @IsString()
  @MinLength(3)
  @MaxLength(100)
  @IsNotEmpty()
  @ApiProperty({ example: 'Billetera' })
  nombre: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @ApiProperty({ example: 0 })
  saldo: number;

  @Matches(/^[A-Z]{3}$/, { message: PerfilErrorMensaje.MONEDA })
  @ApiProperty({ example: 'ARS' })
  moneda: string;

  @IsEnum(TipoCuenta)
  @ApiProperty({ enum: TipoCuenta })
  tipo: TipoCuenta;

  @SoloCampos(CAMPOS_CUENTA)
  readonly _forma?: never;
}

export class ConfiguracionInicialDto {
  @ValidateNested()
  @Type(() => CuentaInicialDto)
  @IsNotEmpty()
  @ApiProperty({ type: CuentaInicialDto })
  cuenta: CuentaInicialDto;

  @Matches(/^[A-Z]{3}$/, { message: PerfilErrorMensaje.MONEDA })
  @ApiProperty({ example: 'ARS' })
  moneda_base: string;

  @IsOptional()
  @IsString({ message: PerfilErrorMensaje.ZONA_HORARIA })
  @IsNotEmpty({ message: PerfilErrorMensaje.ZONA_HORARIA })
  @MaxLength(64, { message: PerfilErrorMensaje.ZONA_HORARIA })
  @ApiPropertyOptional({ example: 'America/Argentina/Cordoba' })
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
