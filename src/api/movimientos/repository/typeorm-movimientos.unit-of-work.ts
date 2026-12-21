import { CategoriaEntity } from '@/api/categorias/entity/categoria.entyty';
import { CuentaEntity } from '@/api/cuentas/entity/cuenta.entity';
import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { MovimientoEntity } from '../entity/movimientos.entity';
import {
  DatosMovimiento,
  MovimientoRegistrado,
  TransaccionMovimientos,
  UnidadDeTrabajoMovimientos,
} from './movimientos.unit-of-work';

class TypeOrmTransaccionMovimientos implements TransaccionMovimientos {
  constructor(private readonly manager: EntityManager) {}

  async bloquearMovimiento(
    id: string,
    usuarioId: string,
  ): Promise<MovimientoRegistrado | null> {
    const fila = await this.manager
      .createQueryBuilder(MovimientoEntity, 'm')
      .addSelect('m.deletedAt')
      .withDeleted()
      .loadAllRelationIds()
      .where('m.id = :id AND m.usuario_id = :usuarioId', { id, usuarioId })
      .setLock('pessimistic_write')
      .getOne();

    if (!fila) return null;

    return {
      tipo: fila.tipo,
      estado: fila.estado,
      fecha: fila.fecha,
      concepto: fila.concepto,
      movimiento: fila.movimiento,
      categoriaId: fila.categoria as unknown as string,
      cuentaId: fila.cuenta as unknown as string,
      contraparte: fila.contraparte,
      nota: fila.nota,
      transferenciaTipo: fila.transferenciaTipo,
      borrado: !!fila.deletedAt,
    };
  }

  existeCuenta(id: string, usuarioId: string, incluirBorradas: boolean) {
    return this.manager.exists(CuentaEntity, {
      where: { id, usuario: { id: usuarioId } },
      withDeleted: incluirBorradas,
    });
  }

  async tipoDeCategoria(
    id: string,
    usuarioId: string,
    incluirBorradas: boolean,
  ) {
    const categoria = await this.manager.findOne(CategoriaEntity, {
      where: { id, usuario: { id: usuarioId } },
      withDeleted: incluirBorradas,
    });
    return categoria?.tipo ?? null;
  }

  async crear(usuarioId: string, datos: DatosMovimiento) {
    const { id } = await this.manager.save(MovimientoEntity, {
      ...this.aColumnas(datos),
      usuario: { id: usuarioId },
    });
    return id;
  }

  async actualizar(id: string, datos: DatosMovimiento) {
    await this.manager.update(MovimientoEntity, id, this.aColumnas(datos));
  }

  async borrar(id: string) {
    await this.manager.softDelete(MovimientoEntity, id);
  }

  async restaurar(id: string) {
    await this.manager.restore(MovimientoEntity, id);
  }

  private aColumnas({ categoriaId, cuentaId, ...resto }: DatosMovimiento) {
    return {
      ...resto,
      categoria: { id: categoriaId },
      cuenta: { id: cuentaId },
    };
  }
}

@Injectable()
export class TypeOrmUnidadDeTrabajoMovimientos implements UnidadDeTrabajoMovimientos {
  constructor(private readonly dataSource: DataSource) {}

  ejecutar<T>(trabajo: (tx: TransaccionMovimientos) => Promise<T>): Promise<T> {
    return this.dataSource.transaction((manager) =>
      trabajo(new TypeOrmTransaccionMovimientos(manager)),
    );
  }
}
