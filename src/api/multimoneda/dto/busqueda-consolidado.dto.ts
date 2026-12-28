import { IsOptional, Validate } from 'class-validator';
import { MesConsolidado } from '../validations/mes-consolidado.validator';

export class BusquedaConsolidadoDto {
  /** Mes a consultar (AAAA-MM-01). Sin mes: el mes actual de Córdoba. */
  @IsOptional()
  @Validate(MesConsolidado)
  readonly mes?: string;
}
