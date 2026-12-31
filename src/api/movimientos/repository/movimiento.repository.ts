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
import {
  AgregadoMensual,
  FiltrosMensual,
} from '../interfaces/mensual.interface';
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
      // El pago de una tarjeta no es ingreso ni egreso del mes.
      .andWhere("m.tipo <> 'pago_tarjeta'")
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

  private mensualQb(
    usuarioId: string,
    desde: string,
    hastaExcl: string,
    f: FiltrosMensual,
  ) {
    const qb = this.repository
      .createQueryBuilder('m')
      .where('m.usuario_id = :usuarioId', { usuarioId })
      .andWhere('m.fecha >= :desde AND m.fecha < :hastaExcl', {
        desde,
        hastaExcl,
      });
    if (f.concepto) {
      // Se escapan % y _ para que el texto se busque tal cual.
      const texto = f.concepto.replace(/[\\%_]/g, (c) => `\\${c}`);
      qb.andWhere("m.concepto ILIKE :concepto ESCAPE '\\'", {
        concepto: `%${texto}%`,
      });
    }
    if (f.cuentaId)
      qb.andWhere('m.cuenta_id = :cuentaId', { cuentaId: f.cuentaId });
    if (f.categoriaId) {
      qb.andWhere('m.categoria_id = :categoriaId', {
        categoriaId: f.categoriaId,
      });
    }
    if (f.tipo) qb.andWhere('m.tipo = :tipo', { tipo: f.tipo });
    if (f.estado !== undefined) {
      qb.andWhere('m.estado = :estado', { estado: f.estado });
    }
    return qb;
  }

  async listarMensual(
    usuarioId: string,
    desde: string,
    hastaExcl: string,
    filtros: FiltrosMensual,
    skip: number,
    take: number,
  ): Promise<[MovimientoEntity[], number]> {
    return await this.mensualQb(usuarioId, desde, hastaExcl, filtros)
      // La cuenta es NOT NULL con FK: inner join. La categoría es NULL solo en
      // el pago de tarjeta: left join. Incluye las archivadas (borrado lógico).
      // Los movimientos borrados siguen fuera.
      .withDeleted()
      .andWhere('m.deleted_at IS NULL')
      .innerJoinAndSelect('m.cuenta', 'cuenta')
      .leftJoinAndSelect('m.categoria', 'categoria')
      .orderBy('m.fecha', 'DESC')
      .addOrderBy('m.id', 'DESC')
      .skip(skip)
      .take(take)
      .getManyAndCount();
  }

  async agregadosMensual(
    usuarioId: string,
    desde: string,
    hastaExcl: string,
    filtros: FiltrosMensual,
  ): Promise<AgregadoMensual[]> {
    const filas = await this.mensualQb(usuarioId, desde, hastaExcl, filtros)
      .select('m.tipo', 'tipo')
      .addSelect('m.estado', 'estado')
      .addSelect('m.transferencia_tipo', 'transferenciaTipo')
      .addSelect('COALESCE(SUM(m.importe), 0)', 'movimiento')
      .groupBy('m.tipo')
      .addGroupBy('m.estado')
      .addGroupBy('m.transferencia_tipo')
      .getRawMany();
    return filas.map((f) => ({
      tipo: f.tipo,
      estado: Number(f.estado),
      transferenciaTipo: f.transferenciaTipo ?? null,
      movimiento: Number(f.movimiento),
    }));
  }

  async agregadosAjustes(
    usuarioId: string,
    desde: string,
    hastaExcl: string,
    f: FiltrosMensual,
  ): Promise<AgregadoMensual[]> {
    // Un ajuste no tiene categoría, no es Ingreso ni Egreso y siempre está pagado.
    if (f.categoriaId || f.tipo || (f.estado !== undefined && f.estado !== 1)) {
      return [];
    }
    const texto = f.concepto?.replace(/[\\%_]/g, (c) => `\\${c}`);
    const filas: { direccion: string; total: string }[] =
      await this.repository.query(
        `
       SELECT
	        MS.direccion AS direccion,
	        COALESCE(SUM(MS.importe), 0) AS total
       FROM vw_movimientos_saldo AS MS
       WHERE MS.usuario_id = $1::UUID
	        AND MS.origen = 'ajuste'
	        AND MS.estado = 1
	        AND MS.deleted_at IS NULL
	        AND MS.fecha >= $2::DATE
	        AND MS.fecha < $3::DATE
	        AND ($4::UUID IS NULL OR MS.cuenta_id = $4::UUID)
	        AND ($5::TEXT IS NULL OR MS.concepto ILIKE $5::TEXT ESCAPE '\\')
       GROUP BY MS.direccion
        `,
        [
          usuarioId,
          desde,
          hastaExcl,
          f.cuentaId ?? null,
          texto ? `%${texto}%` : null,
        ],
      );
    return filas.map((fila) => ({
      tipo: 'Ajuste',
      estado: 1,
      transferenciaTipo: null,
      movimiento: Number(fila.total),
      direccion: fila.direccion,
    }));
  }

  async diaInicioMes(usuarioId: string): Promise<number> {
    const filas: { dia: number }[] = await this.repository.query(
      `
       SELECT
	        US.dia_inicio_mes::INT AS dia
       FROM usuarios AS US
       WHERE US.id = $1::UUID
	        AND US.deleted_at IS NULL
      `,
      [usuarioId],
    );
    return filas[0]?.dia ?? 1;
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
