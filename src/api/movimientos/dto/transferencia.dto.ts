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
}
