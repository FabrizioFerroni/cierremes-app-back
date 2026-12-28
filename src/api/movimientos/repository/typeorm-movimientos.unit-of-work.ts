import { CategoriaEntity } from '@/api/categorias/entity/categoria.entyty';
import { CuentaEntity } from '@/api/cuentas/entity/cuenta.entity';
import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { Tipos } from '@/shared/utils/enums/tipos.enum';
import { MovimientoEntity } from '../entity/movimientos.entity';
import {
  DatosMovimiento,
  MovimientoRegistrado,
  TipoCambioDeTabla,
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
      .addSelect([
        'm.deletedAt',
        'm.moneda',
        'm.tipoCambio',
        'm.fechaTipoCambio',
        'm.monedaBaseTc',
        'm.tipoCambioOrigen',
      ])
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
      aliasCbu: fila.aliasCbu,
      nota: fila.nota,
      transferenciaTipo: fila.transferenciaTipo,
      transferenciaId: fila.transferenciaId,
      moneda: fila.moneda,
      tipoCambio: fila.tipoCambio,
      fechaTipoCambio: fila.fechaTipoCambio,
      monedaBaseTc: fila.monedaBaseTc,
      tipoCambioOrigen: fila.tipoCambioOrigen,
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

  async monedaDeCuenta(id: string, usuarioId: string) {
    const cuenta = await this.manager.findOne(CuentaEntity, {
      where: { id, usuario: { id: usuarioId } },
    });
    return cuenta?.moneda ?? null;
  }

  async monedaBaseDe(usuarioId: string) {
    const filas: { monedaBase: string }[] = await this.manager.query(
      `
       SELECT
	        US.moneda_base AS "monedaBase"
       FROM usuarios AS US
       WHERE US.id = $1::UUID
      `,
      [usuarioId],
    );
    return filas[0].monedaBase;
  }

  async tipoCambioDeTabla(
    usuarioId: string,
    monedaOrigen: string,
    monedaDestino: string,
    fecha: string,
  ): Promise<TipoCambioDeTabla | null> {
    const filas: TipoCambioDeTabla[] = await this.manager.query(
      `
       SELECT
	        TC.valor::FLOAT8 AS valor,
	        TC.fecha::TEXT AS fecha
       FROM tipos_cambio AS TC
       WHERE TC.usuario_id = $1::UUID
	        AND TC.moneda_origen = $2
	        AND TC.moneda_destino = $3
	        AND TC.fecha <= $4::DATE
       ORDER BY TC.fecha DESC
       LIMIT 1
      `,
      [usuarioId, monedaOrigen, monedaDestino, fecha],
    );
    return filas[0] ?? null;
  }

  async categoriaSistema(usuarioId: string, clave: string, tipo: Tipos) {
    const buscar = () =>
      this.manager.findOne(CategoriaEntity, {
        where: { usuario: { id: usuarioId }, claveSistema: clave, tipo },
      });
    let categoria = await buscar();
    if (!categoria) {
      // Usuarios anteriores a la 010 o creados sin las categorías de sistema.
      await this.manager.query('SELECT crear_categorias_sistema($1)', [
        usuarioId,
      ]);
      categoria = await buscar();
    }
    return categoria.id;
  }

  async bloquearTransferencia(transferenciaId: string, usuarioId: string) {
    const filas = await this.manager
      .createQueryBuilder(MovimientoEntity, 'm')
      .select('m.id')
      .where(
        'm.transferencia_id = :transferenciaId AND m.usuario_id = :usuarioId',
        {
          transferenciaId,
          usuarioId,
        },
      )
      .setLock('pessimistic_write')
      .getMany();
    return filas.map((f) => f.id);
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
