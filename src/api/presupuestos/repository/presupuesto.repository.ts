import { InjectRepository } from '@nestjs/typeorm';
import { Repository, UpdateResult } from 'typeorm';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { PresupuestoEntity } from '../entity/presupuesto.entity';
import {
  ConteoPresupuestos,
  ResultadoCopia,
} from '../interfaces/consulta.interface';
import {
  CategoriaPresupuestable,
  DatosPresupuesto,
  FilaProgreso,
} from '../interfaces/presupuesto.interface';
import { PresupuestoInterfaceRepository } from './presupuesto.interface.repository';

export class PresupuestoRepository
  extends BaseAbstractRepository<PresupuestoEntity>
  implements PresupuestoInterfaceRepository
{
  constructor(
    @InjectRepository(PresupuestoEntity)
    public repository: Repository<PresupuestoEntity>,
  ) {
    super(repository);
  }

  async guardar(data: DatosPresupuesto): Promise<PresupuestoEntity> {
    return await this.save(data);
  }

  async listarProgreso(
    usuarioId: string,
    mes: string,
    skip: number,
    take: number,
  ): Promise<[FilaProgreso[], number]> {
    const filas: FilaProgreso[] = await this.repository.query(
      `
       SELECT
	        VW.id,
	        VW.categoria_id AS "categoriaId",
	        CA.nombre AS "categoriaNombre",
	        CA.descripcion AS "categoriaDescripcion",
	        VW.mes::TEXT AS mes,
	        VW.importe_limite::FLOAT8 AS "importeLimite",
	        VW.umbral_aviso::FLOAT8 AS "umbralAviso",
	        VW.importe_gastado::FLOAT8 AS "importeGastado",
	        VW.importe_pendiente::FLOAT8 AS "importePendiente",
	        VW.importe_restante::FLOAT8 AS "importeRestante",
	        VW.porcentaje_usado::FLOAT8 AS "porcentajeUsado",
	        VW.estado
       FROM vw_presupuestos_progreso AS VW
       LEFT JOIN categorias AS CA ON CA.id = VW.categoria_id
       WHERE VW.usuario_id = $1::UUID
	        AND VW.mes = $2::DATE
       ORDER BY VW.categoria_id NULLS LAST, VW.id
       LIMIT $3
       OFFSET $4
      `,
      [usuarioId, mes, take, skip],
    );
    const conteo: ConteoPresupuestos[] = await this.repository.query(
      `
       SELECT
	        COUNT(*)::INT AS total
       FROM presupuestos AS PR
       WHERE PR.usuario_id = $1::UUID
	        AND PR.mes = $2::DATE
	        AND PR.deleted_at IS NULL
      `,
      [usuarioId, mes],
    );
    return [filas, conteo[0]?.total ?? 0];
  }

  async obtenerPorIdYUsuario(
    id: string,
    usuarioId: string,
  ): Promise<PresupuestoEntity | null> {
    return await this.findByCondition({ where: { id, usuarioId } });
  }

  async actualizar(
    id: string,
    cambios: Partial<DatosPresupuesto>,
  ): Promise<UpdateResult> {
    return await this.update(id, cambios);
  }

  async borrar(id: string): Promise<UpdateResult> {
    return await this.softDelete(id);
  }

  async categoriaDelUsuario(
    categoriaId: string,
    usuarioId: string,
  ): Promise<CategoriaPresupuestable | null> {
    const filas: CategoriaPresupuestable[] = await this.repository.query(
      `
       SELECT
	        CA.tipo,
	        CA.clave_sistema AS "claveSistema",
	        (CA.archivada_en IS NOT NULL) AS archivada,
	        (CA.deleted_at IS NOT NULL) AS eliminada
       FROM categorias AS CA
       WHERE CA.id = $1::UUID
	        AND CA.usuario_id = $2::UUID
      `,
      [categoriaId, usuarioId],
    );
    return filas[0] ?? null;
  }

  async copiarMesAnterior(usuarioId: string, mes: string): Promise<number> {
    const filas: ResultadoCopia[] = await this.repository.query(
      `
       SELECT
	        copiar_presupuestos_mes($1::UUID, $2::DATE) AS creados
      `,
      [usuarioId, mes],
    );
    return Number(filas[0]?.creados ?? 0);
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
}
