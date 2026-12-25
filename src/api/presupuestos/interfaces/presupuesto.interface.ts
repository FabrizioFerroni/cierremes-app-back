import { PresupuestoEntity } from '../entity/presupuesto.entity';
import { ResponsePresupuestoDto } from '../dto/response/response.presupuesto.dto';

export interface DatosPresupuesto extends Omit<
  PresupuestoEntity,
  'id' | 'createdAt' | 'updatedAt' | 'deletedAt'
> {}

/** Progreso tal como lo calcula la vista vw_presupuestos_progreso. */
export interface FilaProgreso extends Omit<
  ResponsePresupuestoDto,
  'categoria'
> {
  categoriaId: string | null;
  categoriaNombre: string | null;
  categoriaDescripcion: string | null;
}

/** Lo que el servicio necesita saber de una categoría del usuario. */
export interface CategoriaPresupuestable {
  tipo: string;
  claveSistema: string | null;
  archivada: boolean;
  eliminada: boolean;
}
