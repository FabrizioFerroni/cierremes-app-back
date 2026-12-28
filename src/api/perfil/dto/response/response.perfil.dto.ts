import { Expose } from 'class-transformer';
import { FormatoFecha } from '../../types/formato-fecha.type';

export class ResponsePerfilDto {
  @Expose()
  nombre: string;

  @Expose()
  apellido: string;

  @Expose()
  email: string;

  @Expose()
  pais: string | null;

  @Expose()
  monedaBase: string;

  @Expose()
  zonaHoraria: string;

  @Expose()
  formatoFecha: FormatoFecha;

  @Expose()
  diaInicioMes: number;
}
