import { Injectable } from '@nestjs/common';
import { UpdateResult } from 'typeorm';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { PresupuestoEntity } from '../entity/presupuesto.entity';
import { ResponsePresupuestoDto } from '../dto/response/response.presupuesto.dto';

export type DatosPresupuesto = Omit<
  PresupuestoEntity,
  'id' | 'createdAt' | 'updatedAt' | 'deletedAt'
>;

/** Progreso tal como lo calcula la vista vw_presupuestos_progreso. */
export type FilaProgreso = Omit<ResponsePresupuestoDto, 'categoria'> & {
  categoriaId: string | null;
  categoriaNombre: string | null;
  categoriaDescripcion: string | null;
};

/** Lo que el servicio necesita saber de una categoría del usuario. */
export type CategoriaPresupuestable = {
  tipo: string;
  claveSistema: string | null;
  archivada: boolean;
  eliminada: boolean;
};

@Injectable()
export abstract class PresupuestoInterfaceRepository extends BaseAbstractRepository<PresupuestoEntity> {
  abstract guardar(data: DatosPresupuesto): Promise<PresupuestoEntity>;
  abstract listarProgreso(
    usuarioId: string,
    mes: string,
    skip: number,
    take: number,
  ): Promise<[FilaProgreso[], number]>;
  abstract obtenerPorIdYUsuario(
    id: string,
    usuarioId: string,
  ): Promise<PresupuestoEntity | null>;
  abstract actualizar(
    id: string,
    cambios: Partial<DatosPresupuesto>,
  ): Promise<UpdateResult>;
  abstract borrar(id: string): Promise<UpdateResult>;
  /** null si la categoría no existe o es de otro usuario. */
  abstract categoriaDelUsuario(
    categoriaId: string,
    usuarioId: string,
  ): Promise<CategoriaPresupuestable | null>;
  /** Copia los presupuestos del mes anterior; devuelve cuántos creó. */
  abstract copiarMesAnterior(usuarioId: string, mes: string): Promise<number>;
}
