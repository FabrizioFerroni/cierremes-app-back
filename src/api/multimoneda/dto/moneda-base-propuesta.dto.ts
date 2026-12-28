import { IsOptional, Matches } from 'class-validator';
import { MultimonedaErrorMensaje } from '../messages/multimoneda.message';

export class MonedaBasePropuestaDto {
  /** País (ISO 3166-1 alfa-2) detectado por quien consulta; opcional. */
  @IsOptional()
  @Matches(/^[A-Za-z]{2}$/, { message: MultimonedaErrorMensaje.PAIS })
  readonly pais?: string;
}
