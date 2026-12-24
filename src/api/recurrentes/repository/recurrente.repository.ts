import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, UpdateResult } from 'typeorm';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { RecurrenteEntity } from '../entity/recurrente.entity';
import { ID_PROCESO_RECURRENTES } from '../domain/proceso';
import {
  ContextoGeneracion,
  DatosRecurrente,
  FiltrosRecurrentes,
  RecurrenteInterfaceRepository,
} from './recurrente.interface.repository';

export class RecurrenteRepository
  extends BaseAbstractRepository<RecurrenteEntity>
  implements RecurrenteInterfaceRepository
{
  constructor(
    @InjectRepository(RecurrenteEntity)
    public repository: Repository<RecurrenteEntity>,
  ) {
    super(repository);
  }

  async guardar(data: DatosRecurrente): Promise<RecurrenteEntity> {
    return await this.save(data);
  }

  async listarPorUsuario(
    usuarioId: string,
    skip: number,
    take: number,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    _filtros: FiltrosRecurrentes = {},
  ): Promise<[RecurrenteEntity[], number]> {
    return await this.findAndCount({
      where: { usuarioId },
      order: { fechaInicio: 'ASC', concepto: 'ASC', id: 'ASC' },
      skip,
      take,
    });
  }

  async obtenerPorIdYUsuario(
    id: string,
    usuarioId: string,
  ): Promise<RecurrenteEntity | null> {
    return await this.findByCondition({ where: { id, usuarioId } });
  }

  async actualizar(
    id: string,
    cambios: Partial<DatosRecurrente>,
  ): Promise<UpdateResult> {
    return await this.update(id, cambios);
  }

  async borrar(id: string): Promise<UpdateResult> {
    return await this.softDelete(id);
  }

  async cuentaActivaDelUsuario(
    cuentaId: string,
    usuarioId: string,
  ): Promise<boolean> {
    const filas: { existe: number }[] = await this.repository.query(
      `SELECT 1 AS existe FROM cuentas
        WHERE id = $1 AND usuario_id = $2
          AND deleted_at IS NULL AND archivada_en IS NULL`,
      [cuentaId, usuarioId],
    );
    return filas.length > 0;
  }

  async categoriaActivaDelUsuario(
    categoriaId: string,
    usuarioId: string,
    tipo: string,
  ): Promise<boolean> {
    const filas: { existe: number }[] = await this.repository.query(
      `SELECT 1 AS existe FROM categorias
        WHERE id = $1 AND usuario_id = $2 AND tipo = $3
          AND clave_sistema IS NULL
          AND deleted_at IS NULL AND archivada_en IS NULL`,
      [categoriaId, usuarioId, tipo],
    );
    return filas.length > 0;
  }

  async enTransaccion<T>(
    trabajo: (contexto: ContextoGeneracion) => Promise<T>,
  ): Promise<T> {
    return await this.repository.manager.transaction((tx) =>
      trabajo(this.contexto(tx)),
    );
  }

  private contexto(tx: EntityManager): ContextoGeneracion {
    return {
      ultimoProceso: async (bloquear) => {
        const filas: { ultimo: string | null }[] = await tx.query(
          `SELECT ultimo_proceso::text AS ultimo FROM procesos_recurrentes
            WHERE id = $1 ${bloquear ? 'FOR UPDATE' : ''}`,
          [ID_PROCESO_RECURRENTES],
        );
        return filas[0]?.ultimo ?? null;
      },

      plantillasActivas: async (desde, hasta, usuarioId) =>
        await tx.query(
          `SELECT r.id, r.usuario_id AS "usuarioId", r.cuenta_id AS "cuentaId",
                  r.categoria_id AS "categoriaId", r.tipo, r.concepto,
                  r.importe::float8 AS importe, r.frecuencia,
                  r.dia_ejecucion AS "diaEjecucion",
                  r.fecha_inicio::text AS "fechaInicio", r.fecha_fin::text AS "fechaFin"
             FROM recurrentes r
             JOIN cuentas c ON c.id = r.cuenta_id
             JOIN categorias k ON k.id = r.categoria_id
            WHERE r.deleted_at IS NULL AND r.estado = 'activa'
              AND r.fecha_inicio <= $2::date
              AND (r.fecha_fin IS NULL OR r.fecha_fin >= $1::date)
              AND c.deleted_at IS NULL AND c.archivada_en IS NULL
              AND k.deleted_at IS NULL AND k.archivada_en IS NULL
              AND ($3::uuid IS NULL OR r.usuario_id = $3::uuid)
            ORDER BY r.id`,
          [desde, hasta, usuarioId ?? null],
        ),

      insertarOcurrencias: async (r, fechas) => {
        const nuevos: { id: string }[] = await tx.query(
          `INSERT INTO movimientos
             (tipo, estado, fecha, concepto, importe, categoria_id, cuenta_id,
              usuario_id, recurrente_id, recurrente_fecha)
           SELECT $1, 0, f, $2, $3, $4, $5, $6, $7, f
             FROM unnest($8::date[]) AS f
           ON CONFLICT (recurrente_id, recurrente_fecha) DO NOTHING
           RETURNING id`,
          [
            r.tipo,
            r.concepto,
            r.importe,
            r.categoriaId,
            r.cuentaId,
            r.usuarioId,
            r.id,
            fechas,
          ],
        );
        return nuevos.length;
      },

      avanzarUltimoProceso: async (hoy) => {
        await tx.query(
          `UPDATE procesos_recurrentes
              SET ultimo_proceso = GREATEST(COALESCE(ultimo_proceso, $1::date), $1::date),
                  actualizado_en = now()
            WHERE id = $2::uuid`,
          [hoy, ID_PROCESO_RECURRENTES],
        );
      },
    };
  }
}
