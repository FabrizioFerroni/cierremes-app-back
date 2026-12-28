import { ApiProperty } from '@nestjs/swagger';
import {
  IsDate,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
} from 'class-validator';

/** Transferencia interna entre dos cuentas propias (FR-05). */
export class AgregarTransferenciaDto {
  @IsUUID()
  @IsNotEmpty()
  @ApiProperty()
  cuenta_origen_id: string;

  @IsUUID()
  @IsNotEmpty()
  @ApiProperty()
  cuenta_destino_id: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @IsNotEmpty()
  @ApiProperty()
  importe: number;

  @IsDate()
  @IsNotEmpty()
  @ApiProperty()
  fecha: Date;

  @IsIn([0, 1])
  @IsNotEmpty()
  @ApiProperty()
  estado: number;

  @IsString()
  @IsOptional()
  @ApiProperty({ required: false, nullable: true })
  nota?: string | null;

  /** Importe que entra en la cuenta destino; obligatorio si las monedas difieren. */
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @IsOptional()
  @ApiProperty({ required: false, example: 108 })
  importe_destino?: number;

  /** Tipo de cambio de la pata de origen a la moneda base. */
  @IsNumber({ maxDecimalPlaces: 8 })
  @IsPositive()
  @IsOptional()
  @ApiProperty({ required: false, example: 1100 })
  tipo_cambio_origen?: number;

  /** Tipo de cambio de la pata de destino a la moneda base. */
  @IsNumber({ maxDecimalPlaces: 8 })
  @IsPositive()
  @IsOptional()
  @ApiProperty({ required: false, example: 1000 })
  tipo_cambio_destino?: number;
}
