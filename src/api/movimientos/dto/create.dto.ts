import { ApiProperty } from '@nestjs/swagger';
import {
  IsDate,
  IsEnum,
  IsIn,
  IsPositive,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MinLength,
} from 'class-validator';
import {
  TRANSFERENCIAS,
  TransferenciaTipo,
} from '../entity/movimientos.entity';
import { Tipos } from '@/shared/utils/enums/tipos.enum';

export class AgregarMovimientoDto {
  @IsEnum(Tipos)
  @IsNotEmpty()
  @ApiProperty()
  tipo: Tipos;

  @IsIn([0, 1])
  @IsNotEmpty()
  @ApiProperty()
  estado: number;

  @IsDate()
  @IsNotEmpty()
  @ApiProperty()
  fecha: Date;

  @IsString()
  @MinLength(1)
  @IsNotEmpty()
  @ApiProperty()
  concepto: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @IsNotEmpty()
  @ApiProperty()
  movimiento: number;

  @IsUUID()
  @IsNotEmpty()
  @ApiProperty()
  categoria_id: string;

  @IsUUID()
  @IsNotEmpty()
  @ApiProperty()
  cuenta_id: string;

  @IsString()
  @Matches(/\S/, {
    message: 'La contraparte no puede estar vacía ni tener solo espacios',
  })
  @IsOptional()
  @ApiProperty({ required: false, nullable: true })
  contraparte?: string | null;

  @IsString()
  @IsOptional()
  @ApiProperty({ required: false, nullable: true })
  nota?: string | null;

  @IsIn(TRANSFERENCIAS, {
    message: 'transferencia_tipo debe ser "interna" o "externa"',
  })
  @IsOptional()
  @ApiProperty({ required: false, nullable: true, enum: TRANSFERENCIAS })
  transferencia_tipo?: TransferenciaTipo | null;
}
