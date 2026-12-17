import { ApiProperty } from '@nestjs/swagger';
import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsPositive,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { TipoCuenta } from '../utils/cuentas.enum';

export class AgregarCuentaDto {
  @IsString()
  @MinLength(3)
  @IsNotEmpty()
  @ApiProperty()
  nombre: string;

  @IsString()
  @MinLength(3)
  @IsOptional()
  @ApiProperty()
  descripcion: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsNotEmpty()
  @ApiProperty()
  saldo: number;

  @IsString()
  @MinLength(1)
  @IsOptional()
  @ApiProperty()
  icono: string;

  @IsString()
  @Matches(/^[A-Z]{3}$/, {
    message:
      'La moneda debe ser un código ISO 4217 de 3 letras, por ejemplo ARS',
  })
  @IsNotEmpty()
  @ApiProperty({ example: 'ARS' })
  moneda: string;

  @IsString()
  @IsOptional()
  @MaxLength(30)
  @ApiProperty({ required: false, example: '#2E7D32' })
  color?: string;

  /** Solo para Tarjeta de crédito (AC-01.7). */
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive({ message: 'El límite de crédito debe ser mayor que 0' })
  @IsOptional()
  @ApiProperty({ required: false, example: 5000 })
  limite_credito?: number;

  @IsEnum(TipoCuenta)
  @MinLength(1)
  @IsNotEmpty()
  @ApiProperty()
  tipo: TipoCuenta;

  @IsString()
  @IsOptional()
  @Matches(/\d/, { message: 'El número de cuenta debe tener dígitos' })
  @ApiProperty()
  nro_cuenta: string;

  @IsUUID()
  @IsOptional()
  usuario_id: string;
}
