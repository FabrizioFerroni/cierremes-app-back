import { InjectRepository } from '@nestjs/typeorm';
import { MovimientoEntity } from '../entity/movimientos.entity';
import {
  Between,
  FindOptionsWhere,
  LessThanOrEqual,
  MoreThanOrEqual,
  Repository,
} from 'typeorm';
import { ResponseMovimientoDto } from '../dto/response/response.movimiento.dto';
import { TransformDto } from '@/shared/utils';
import { Inject, Logger } from '@nestjs/common';
import { MovimientoInterfaceRepository } from './movimiento.interface.repository';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';

export class MovimientoRepository
  extends BaseAbstractRepository<MovimientoEntity>
  implements MovimientoInterfaceRepository
{
  private readonly logger = new Logger(MovimientoRepository.name, {
    timestamp: true,
  });

  constructor(
    @InjectRepository(MovimientoEntity)
    public repository: Repository<MovimientoEntity>,
    @Inject(TransformDto)
    private readonly transform: TransformDto<
      MovimientoEntity,
      ResponseMovimientoDto
    >,
  ) {
    super(repository);
  }

  async obtenerTodosPorUsuario(
    usuarioId: string,
    skip?: number,
    take?: number,
  ): Promise<[MovimientoEntity[], number]> {
    return await this.findAndCount({
      skip,
      take,
      where: { usuario: { id: usuarioId } },
      relations: { cuenta: true, categoria: true },
      order: { fecha: 'DESC', id: 'DESC' },
    });
  }

  async exportarPorUsuario(
    usuarioId: string,
    desde?: string,
    hasta?: string,
  ): Promise<MovimientoEntity[]> {
    const where: FindOptionsWhere<MovimientoEntity> = {
      usuario: { id: usuarioId },
    };
    if (desde && hasta) where.fecha = Between(desde, hasta) as never;
    else if (desde) where.fecha = MoreThanOrEqual(desde) as never;
    else if (hasta) where.fecha = LessThanOrEqual(hasta) as never;
    return await this.repository.find({
      where,
      relations: { cuenta: true, categoria: true },
      order: { fecha: 'ASC', createdAt: 'ASC', id: 'ASC' },
    });
  }

  async totalPagado(
    usuarioId: string,
    desde: string,
    hastaExcl: string,
  ): Promise<number> {
    const fila = await this.repository
      .createQueryBuilder('m')
      .select(
        "COALESCE(SUM(CASE WHEN m.tipo = 'Ingreso' THEN m.importe ELSE -m.importe END), 0)",
        'total',
      )
      .where('m.usuario_id = :usuarioId', { usuarioId })
      .andWhere('m.estado = 1')
      // Las transferencias internas mueven plata entre cuentas propias: no alteran el neto.
      .andWhere(
        "(m.transferencia_tipo IS NULL OR m.transferencia_tipo <> 'interna')",
      )
      .andWhere('m.fecha >= :desde AND m.fecha < :hastaExcl', {
        desde,
        hastaExcl,
      })
      .getRawOne<{ total: string }>();
    return Number(fila?.total ?? 0);
  }

  async obtenerPorIdYUserId(
    id: string,
    usuarioId: string,
  ): Promise<MovimientoEntity> {
    return await this.findByCondition({
      where: { id, usuario: { id: usuarioId } },
    });
  }
}
