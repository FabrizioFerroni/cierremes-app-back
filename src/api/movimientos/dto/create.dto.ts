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
  Validate,
  ValidateIf,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import {
  TRANSFERENCIAS,
  TransferenciaTipo,
} from '../entity/movimientos.entity';
import { Tipos } from '@/shared/utils/enums/tipos.enum';

/** La transferencia externa es siempre un egreso (FR-05). */
@ValidatorConstraint({ name: 'externaSoloEgreso', async: false })
export class ExternaSoloEgreso implements ValidatorConstraintInterface {
  validate(valor: unknown, args: ValidationArguments) {
    const { tipo } = args.object as { tipo?: Tipos };
    return valor !== 'externa' || tipo === Tipos.EGRESO;
  }
  defaultMessage() {
    return 'transferencia_tipo "externa" solo se admite con tipo Egreso';
  }
}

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
}
