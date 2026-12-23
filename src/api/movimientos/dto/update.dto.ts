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
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  TRANSFERENCIAS,
  TransferenciaTipo,
} from '../entity/movimientos.entity';
import { Tipos } from '@/shared/utils/enums/tipos.enum';

export class EditarMovimientoDto {
  @IsEnum(Tipos)
  @IsOptional()
  @ApiProperty()
  tipo: Tipos;

  @IsIn([0, 1])
  @IsOptional()
  @ApiProperty()
  estado: number;

  @IsDate()
  @IsOptional()
  @ApiProperty()
  fecha: Date;

  @IsString()
  @MinLength(1)
  @IsOptional()
  @ApiProperty()
  concepto: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @IsOptional()
  @ApiProperty()
  movimiento: number;

  @IsUUID()
  @IsOptional()
  @ApiProperty()
  categoria_id: string;

  @IsUUID()
  @IsOptional()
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
  @MaxLength(100)
  @IsOptional()
  @ApiProperty({ required: false, nullable: true })
  alias_cbu?: string | null;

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
