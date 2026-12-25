import { IsOptional, Validate } from 'class-validator';
import { IsEnteroEnRango } from '@/shared/decorators/validators/is-entero-en-rango.decorator';
import {
  BUSQUEDA_LIMITE_MAXIMO,
  BUSQUEDA_PAGINA_MAXIMA,
  DefaultPageSize,
} from '@/shared/utils/constants/querying';
import { MesPresupuesto } from '../validations/mes.validators';

export class BusquedaPresupuestoDto {
  /** Mes a consultar (AAAA-MM-01). Sin mes: el mes actual de Córdoba. */
  @IsOptional()
  @Validate(MesPresupuesto)
  readonly mes?: string;

  @IsOptional()
  @IsEnteroEnRango(1, BUSQUEDA_PAGINA_MAXIMA)
  readonly page?: number = 1;

  @IsOptional()
  @IsEnteroEnRango(1, BUSQUEDA_LIMITE_MAXIMO)
  readonly limit?: number = DefaultPageSize.PRESUPUESTO;
}
