import { Exclude, Expose } from 'class-transformer';
import { Tipos } from '@/shared/utils/enums/tipos.enum';
import { Frecuencia } from '../../domain/ocurrencias';
import { EstadoRecurrente } from '../../domain/plantilla';

export class ResponseRecurrenteDto {
  @Expose()
  id: string;

  @Expose()
  concepto: string;

  @Expose()
  tipo: Tipos;

  @Expose()
  importe: number;

  @Expose()
  categoriaId: string;

  @Expose()
  cuentaId: string;

  @Expose()
  frecuencia: Frecuencia;

  @Expose()
  diaEjecucion: number;

  @Expose()
  fechaInicio: string;

  @Expose()
  fechaFin: string | null;

  @Expose()
  estado: EstadoRecurrente;

  @Exclude()
  usuarioId: string;

  @Exclude()
  createdAt: Date;

  @Exclude()
  updatedAt: Date;

  @Exclude()
  deletedAt: Date | null;
}
