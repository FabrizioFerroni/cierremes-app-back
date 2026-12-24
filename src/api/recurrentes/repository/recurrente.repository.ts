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
      `SELECT
         1 AS existe
       FROM cuentas AS CU
       WHERE
         CU.id = $1::UUID
         AND CU.usuario_id = $2::UUID
         AND CU.deleted_at IS NULL
         AND CU.archivada_en IS NULL`,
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
      `SELECT
         1 AS existe
       FROM categorias AS CA
       WHERE
         CA.id = $1::UUID
         AND CA.usuario_id = $2::UUID
         AND CA.tipo = $3
         AND CA.clave_sistema IS NULL
         AND CA.deleted_at IS NULL
         AND CA.archivada_en IS NULL`,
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
          `SELECT
             PR.ultimo_proceso::TEXT AS ultimo
           FROM procesos_recurrentes AS PR
           WHERE
             PR.id = $1::UUID
           ${bloquear ? 'FOR UPDATE' : ''}`,
          [ID_PROCESO_RECURRENTES],
        );
        return filas[0]?.ultimo ?? null;
      },

      plantillasActivas: async (desde, hasta, usuarioId) =>
        await tx.query(
          `SELECT
             VR.id,
             VR.usuario_id AS "usuarioId",
             VR.cuenta_id AS "cuentaId",
             VR.categoria_id AS "categoriaId",
             VR.tipo,
             VR.concepto,
             VR.importe::FLOAT8 AS importe,
             VR.frecuencia,
             VR.dia_ejecucion AS "diaEjecucion",
             VR.fecha_inicio::TEXT AS "fechaInicio",
             VR.fecha_fin::TEXT AS "fechaFin"
           FROM vw_recurrentes_vigentes AS VR
           WHERE
             VR.fecha_inicio <= $2::DATE
             AND (
               VR.fecha_fin IS NULL
               OR VR.fecha_fin >= $1::DATE
             )
             AND (
               $3::UUID IS NULL
               OR VR.usuario_id = $3::UUID
             )
           ORDER BY VR.id`,
          [desde, hasta, usuarioId ?? null],
        ),

      insertarOcurrencias: async (r, fechas) => {
        const nuevos: { id: string }[] = await tx.query(
          `INSERT INTO movimientos (
             tipo,
             estado,
             fecha,
             concepto,
             importe,
             categoria_id,
             cuenta_id,
             usuario_id,
             recurrente_id,
             recurrente_fecha
           )
           SELECT
             $1,
             0,
             FE.fecha,
             $2,
             $3,
             $4::UUID,
             $5::UUID,
             $6::UUID,
             $7::UUID,
             FE.fecha
           FROM UNNEST($8::DATE[]) AS FE(fecha)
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
           SET
             ultimo_proceso = GREATEST(COALESCE(ultimo_proceso, $1::DATE), $1::DATE),
             actualizado_en = NOW()
           WHERE
             id = $2::UUID`,
          [hoy, ID_PROCESO_RECURRENTES],
        );
      },
    };
  }
}
