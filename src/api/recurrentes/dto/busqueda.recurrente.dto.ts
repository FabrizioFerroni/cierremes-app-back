import { IsOptional } from 'class-validator';
import { IsEnteroEnRango } from '@/shared/decorators/validators/is-entero-en-rango.decorator';
import {
  BUSQUEDA_LIMITE_MAXIMO,
  BUSQUEDA_PAGINA_MAXIMA,
  DefaultPageSize,
} from '@/shared/utils/constants/querying';

/**
 * Paginación del listado de plantillas. Los filtros (estado, frecuencia, tipo,
 * texto) se agregan acá más adelante y viajan al repositorio en FiltrosRecurrentes.
 */
export class BusquedaRecurrenteDto {
  @IsOptional()
  @IsEnteroEnRango(1, BUSQUEDA_PAGINA_MAXIMA)
  readonly page?: number = 1;

  @IsOptional()
  @IsEnteroEnRango(1, BUSQUEDA_LIMITE_MAXIMO)
  readonly limit?: number = DefaultPageSize.RECURRENTE;
}
