import { IsEnteroEnRango } from '@/shared/decorators/validators/is-entero-en-rango.decorator';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import {
  BUSQUEDA_LIMITE_DEFECTO,
  BUSQUEDA_LIMITE_MAXIMO,
  BUSQUEDA_PAGINA_MAXIMA,
  BUSQUEDA_TEXTO_MAXIMO,
} from '../constants/querying';

/** Paginación con búsqueda por nombre: cuentas y categorías. */
export class BusquedaPaginadaDto {
  @IsOptional()
  @IsEnteroEnRango(1, BUSQUEDA_PAGINA_MAXIMA)
  readonly page?: number = 1;

  @IsOptional()
  @IsEnteroEnRango(1, BUSQUEDA_LIMITE_MAXIMO)
  readonly limit?: number = BUSQUEDA_LIMITE_DEFECTO;

  /** Texto a buscar dentro del nombre; sin distinguir mayúsculas. */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'q debe ser un texto' })
  @MaxLength(BUSQUEDA_TEXTO_MAXIMO, {
    message: `q debe tener entre 0 y ${BUSQUEDA_TEXTO_MAXIMO} caracteres`,
  })
  readonly q?: string = '';
}
