import { InjectRepository } from '@nestjs/typeorm';
import { MovimientoEntity } from '../entity/movimientos.entity';
import { Repository } from 'typeorm';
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

  async obtenerPorIdYUserId(
    id: string,
    usuarioId: string,
  ): Promise<MovimientoEntity> {
    return await this.findByCondition({
      where: { id, usuario: { id: usuarioId } },
    });
  }
}
