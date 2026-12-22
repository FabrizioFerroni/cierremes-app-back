import { Injectable } from '@nestjs/common';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { MovimientoEntity } from '../entity/movimientos.entity';

/** Filtros de la vista mensual (todos opcionales, se combinan con AND). */
export interface FiltrosMensual {
  concepto?: string;
  cuentaId?: string;
  categoriaId?: string;
  tipo?: string;
  estado?: number;
}

export interface AgregadoMensual {
  tipo: string;
  estado: number;
  transferenciaTipo: string | null;
  movimiento: number;
}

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
  /** Neto pagado (ingresos menos egresos, sin transferencias internas) con fecha en [desde, hastaExcl). */
  abstract totalPagado(
    usuarioId: string,
    desde: string,
    hastaExcl: string,
  ): Promise<number>;
  /** Página del mes [desde, hastaExcl) con filtros, por fecha descendente. */
  abstract listarMensual(
    usuarioId: string,
    desde: string,
    hastaExcl: string,
    filtros: FiltrosMensual,
    skip: number,
    take: number,
  ): Promise<[MovimientoEntity[], number]>;
  /** Sumas por tipo, estado y transferencia del mes, con los mismos filtros. */
  abstract agregadosMensual(
    usuarioId: string,
    desde: string,
    hastaExcl: string,
    filtros: FiltrosMensual,
  ): Promise<AgregadoMensual[]>;
}
