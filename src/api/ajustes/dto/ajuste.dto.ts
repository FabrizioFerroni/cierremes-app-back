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
  Matches,
} from 'class-validator';
import { AjusteErrorMensaje } from '../messages/ajustes.messages';
import { DIRECCIONES_AJUSTE, DireccionAjuste } from '../types/ajuste.type';

/** Alta de un ajuste de saldo (FR-16): ni ingreso ni egreso, corrige el saldo de una cuenta. */
export class AjusteDto {
  @IsUUID()
  @IsNotEmpty()
  @ApiProperty()
  cuenta_id: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @IsNotEmpty()
  @ApiProperty({ example: 50 })
  importe: number;

  @IsIn(DIRECCIONES_AJUSTE)
  @IsNotEmpty()
  @ApiProperty({ enum: DIRECCIONES_AJUSTE })
  direccion: DireccionAjuste;

  @IsDate()
  @IsNotEmpty()
  @ApiProperty()
  fecha: Date;

  @IsString()
  @IsNotEmpty()
  @Matches(/\S/, { message: AjusteErrorMensaje.ADJUSTMENT_REASON_REQUIRED })
  @ApiProperty()
  motivo: string;

  @IsString()
  @IsOptional()
  @ApiProperty({ required: false, nullable: true })
  nota?: string | null;
}
