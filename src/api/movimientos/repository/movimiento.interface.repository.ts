import { Injectable } from '@nestjs/common';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { MovimientoEntity } from '../entity/movimientos.entity';

@Injectable()
export abstract class MovimientoInterfaceRepository extends BaseAbstractRepository<MovimientoEntity> {
  abstract obtenerTodosPorUsuario(
    usuarioId: string,
    skip?: number,
    take?: number,
  ): Promise<[MovimientoEntity[], number]>;
  abstract obtenerPorIdYUserId(
    id: string,
    usuarioId: string,
  ): Promise<MovimientoEntity>;
  abstract exportarPorUsuario(
    usuarioId: string,
    desde?: string,
    hasta?: string,
  ): Promise<MovimientoEntity[]>;
  /** Suma de importes pagados con fecha en [desde, hastaExcl). */
  abstract totalPagado(
    usuarioId: string,
    desde: string,
    hastaExcl: string,
  ): Promise<number>;
}
