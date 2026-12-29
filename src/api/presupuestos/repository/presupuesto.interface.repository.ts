import { Injectable } from '@nestjs/common';
import { UpdateResult } from 'typeorm';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { PresupuestoEntity } from '../entity/presupuesto.entity';
import {
  CategoriaPresupuestable,
  DatosPresupuesto,
  FilaProgreso,
} from '../interfaces/presupuesto.interface';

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

  /** Día de inicio de mes del perfil (1 si no hay). */
  abstract diaInicioMes(usuarioId: string): Promise<number>;
}
