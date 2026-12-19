import { ApiProperty } from '@nestjs/swagger';
import {
  IsEnum,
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

export class EditarCuentaDto {
  @IsString()
  @MinLength(3)
  @IsOptional()
  @ApiProperty()
  nombre: string;

  @IsString()
  @MinLength(3)
  @IsOptional()
  @ApiProperty()
  descripcion: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsOptional()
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
  @IsOptional()
  @ApiProperty()
  moneda: string;

  @IsString()
  @IsOptional()
  @MaxLength(30)
  @ApiProperty({ required: false })
  color?: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive({ message: 'El límite de crédito debe ser mayor que 0' })
  @IsOptional()
  @ApiProperty({ required: false })
  limite_credito?: number;

  @IsEnum(TipoCuenta)
  @MinLength(1)
  @IsOptional()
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
