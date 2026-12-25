import { Expose } from 'class-transformer';
import { EstadoPresupuesto } from '../../domain/progreso';

/** Progreso de un presupuesto; no incluye usuarioId ni fechas internas. */
export class ResponsePresupuestoDto {
  @Expose()
  id: string;

  /** null = presupuesto global del mes. */
  @Expose()
  categoriaId: string | null;

  @Expose()
  mes: string;

  @Expose()
  importeLimite: number;

  @Expose()
  umbralAviso: number;

  @Expose()
  importeGastado: number;

  @Expose()
  importePendiente: number;

  @Expose()
  importeRestante: number;

  @Expose()
  porcentajeUsado: number;

  @Expose()
  estado: EstadoPresupuesto;
}
