import { ApiProperty } from '@nestjs/swagger';
import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { PaginationDto } from '@/shared/utils/dtos/pagination.dto';
import { Tipos } from '@/shared/utils/enums/tipos.enum';

export class MensualMovimientosDto extends PaginationDto {
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, {
    message: 'mes debe tener formato AAAA-MM',
  })
  @ApiProperty({ required: false, example: '2026-12' })
  mes?: string;

  @IsOptional()
  @IsString({ message: 'concepto debe ser texto' })
  @MaxLength(100, { message: 'concepto admite hasta 100 caracteres' })
  @ApiProperty({ required: false })
  concepto?: string;

  @IsOptional()
  @IsUUID('all', { message: 'cuenta_id debe ser un UUID' })
  @ApiProperty({ required: false })
  cuenta_id?: string;

  @IsOptional()
  @IsUUID('all', { message: 'categoria_id debe ser un UUID' })
  @ApiProperty({ required: false })
  categoria_id?: string;

  @IsOptional()
  @IsIn([Tipos.INGRESO, Tipos.EGRESO], {
    message: 'tipo debe ser "Ingreso" o "Egreso"',
  })
  @ApiProperty({ required: false, enum: ['Ingreso', 'Egreso'] })
  tipo?: Tipos;

  @IsOptional()
  @IsIn([0, 1], { message: 'estado debe ser 0 (pendiente) o 1 (pagado)' })
  @ApiProperty({ required: false, enum: [0, 1] })
  estado?: number;
}
