import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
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
  Validate,
  ValidateIf,
} from 'class-validator';
import {
  TRANSFERENCIAS,
  TransferenciaTipo,
} from '../entity/movimientos.entity';
import { Tipos } from '@/shared/utils/enums/tipos.enum';
import { ExternaSoloEgreso } from '../validations/externa-solo-egreso.validator';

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

  // Obligatoria en una transferencia externa; opcional en el resto.
  @ValidateIf(
    (o: AgregarMovimientoDto) =>
      o.transferencia_tipo === 'externa' ||
      (o.contraparte !== undefined && o.contraparte !== null),
  )
  @IsNotEmpty({
    message: 'contraparte es obligatoria en una transferencia externa',
  })
  @IsString()
  @Matches(/\S/, {
    message: 'La contraparte no puede estar vacía ni tener solo espacios',
  })
  @ApiProperty({ required: false, nullable: true })
  contraparte?: string | null;

  /** Alias o CBU de la contraparte (transferencia externa). Opcional. */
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
  @Validate(ExternaSoloEgreso)
  @IsOptional()
  @ApiProperty({ required: false, nullable: true, enum: TRANSFERENCIAS })
  transferencia_tipo?: TransferenciaTipo | null;

  /** Moneda original; debe ser la de la cuenta. Sin ella se toma la de la cuenta. */
  @Matches(/^[A-Z]{3}$/, {
    message: 'moneda debe ser un código de 3 letras mayúsculas',
  })
  @IsOptional()
  @ApiProperty({ required: false, example: 'USD' })
  moneda?: string;

  /** Tipo de cambio manual a la moneda base del usuario. */
  @IsNumber({ maxDecimalPlaces: 8 })
  @IsPositive()
  @IsOptional()
  @ApiProperty({ required: false, example: 1.1 })
  tipo_cambio?: number;

  /** Copia el último tipo de cambio de la tabla diaria (no admite tipo_cambio a la vez). */
  @IsBoolean()
  @IsOptional()
  @ApiProperty({ required: false })
  usar_tipo_cambio_tabla?: boolean;
}
