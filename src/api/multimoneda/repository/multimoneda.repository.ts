import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { TipoCambioEntity } from '../entity/tipo-cambio.entity';
import {
  FilaMovimientoConsolidado,
  FilaTransferenciaCambio,
  MonedaBaseUsuario,
  TotalesConsolidado,
} from '../interfaces/consolidado.interface';
import {
  ConteoFilas,
  DatosTipoCambio,
  FilaTipoCambio,
  FiltroTipoCambio,
} from '../interfaces/tipo-cambio.interface';
import { MultimonedaInterfaceRepository } from './multimoneda.interface.repository';

export class MultimonedaRepository
  extends BaseAbstractRepository<TipoCambioEntity>
  implements MultimonedaInterfaceRepository
{
  constructor(
    @InjectRepository(TipoCambioEntity)
    public repository: Repository<TipoCambioEntity>,
  ) {
    super(repository);
  }

  async guardarTipoCambio(data: DatosTipoCambio): Promise<void> {
    await this.repository.query(
      `
       INSERT INTO tipos_cambio (
	        usuario_id,
	        moneda_origen,
	        moneda_destino,
	        fecha,
	        valor
       )
       VALUES ($1::UUID, $2, $3, $4::DATE, $5::NUMERIC)
       ON CONFLICT (usuario_id, moneda_origen, moneda_destino, fecha)
       DO UPDATE SET
	        valor = EXCLUDED.valor,
	        updated_at = now()
      `,
      [
        data.usuarioId,
        data.monedaOrigen,
        data.monedaDestino,
        data.fecha,
        data.valor,
      ],
    );
  }

  async listarTiposCambio(
    usuarioId: string,
    filtro: FiltroTipoCambio,
    skip: number,
    take: number,
  ): Promise<[FilaTipoCambio[], number]> {
    const params = [
      usuarioId,
      filtro.monedaOrigen ?? null,
      filtro.monedaDestino ?? null,
    ];
    const filas: FilaTipoCambio[] = await this.repository.query(
      `
       SELECT
	        TC.id,
	        TC.moneda_origen AS "monedaOrigen",
	        TC.moneda_destino AS "monedaDestino",
	        TC.fecha::TEXT AS fecha,
	        TC.valor::FLOAT8 AS valor
       FROM tipos_cambio AS TC
       WHERE TC.usuario_id = $1::UUID
	        AND ($2::TEXT IS NULL OR TC.moneda_origen = $2)
	        AND ($3::TEXT IS NULL OR TC.moneda_destino = $3)
       ORDER BY TC.fecha DESC, TC.id
       LIMIT $4
       OFFSET $5
      `,
      [...params, take, skip],
    );
    const conteo: ConteoFilas[] = await this.repository.query(
      `
       SELECT
	        COUNT(*)::INT AS total
       FROM tipos_cambio AS TC
       WHERE TC.usuario_id = $1::UUID
	        AND ($2::TEXT IS NULL OR TC.moneda_origen = $2)
	        AND ($3::TEXT IS NULL OR TC.moneda_destino = $3)
      `,
      params,
    );
    return [filas, conteo[0]?.total ?? 0];
  }

  async obtenerPorIdYUsuario(
    id: string,
    usuarioId: string,
  ): Promise<TipoCambioEntity | null> {
    return await this.findByCondition({ where: { id, usuarioId } });
  }

  async actualizarValor(id: string, valor: number): Promise<void> {
    await this.update(id, { valor });
  }

  async eliminarTipoCambio(id: string): Promise<void> {
    await this.repository.delete(id);
  }

  async monedaBaseDe(usuarioId: string): Promise<string> {
    const filas: MonedaBaseUsuario[] = await this.repository.query(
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

  async totales(usuarioId: string, mes: string): Promise<TotalesConsolidado> {
    const filas: TotalesConsolidado[] = await this.repository.query(
      `
       SELECT
	        COALESCE(SUM(MC.importe_base) FILTER (WHERE MC.tipo = 'Ingreso'), 0)::FLOAT8 AS ingresos,
	        COALESCE(SUM(MC.importe_base) FILTER (WHERE MC.tipo = 'Egreso'), 0)::FLOAT8 AS egresos,
	        COUNT(*) FILTER (WHERE MC.estado_conversion = 'pendiente')::INT AS pendientes
       FROM vw_movimientos_consolidado AS MC
       WHERE MC.usuario_id = $1::UUID
	        AND MC.estado = 1
	        AND MC.deleted_at IS NULL
	        AND MC.transferencia_tipo IS DISTINCT FROM 'interna'
	        AND MC.fecha >= $2::DATE
	        AND MC.fecha < ($2::DATE + INTERVAL '1 month')
      `,
      [usuarioId, mes],
    );
    return filas[0];
  }

  async movimientos(
    usuarioId: string,
    mes: string,
  ): Promise<FilaMovimientoConsolidado[]> {
    return await this.repository.query(
      `
       SELECT
	        MC.id,
	        MC.tipo,
	        MC.moneda,
	        MC.moneda_base AS "monedaBase",
	        MC.importe::FLOAT8 AS importe,
	        MC.tipo_cambio_guardado::FLOAT8 AS "tipoCambioGuardado",
	        MC.moneda_base_tc AS "monedaBaseTc",
	        MC.tc_aplicado::FLOAT8 AS "tcAplicado",
	        MC.fecha_tipo_cambio::TEXT AS "fechaTipoCambio",
	        MC.tipo_cambio_origen AS "tipoCambioOrigen"
       FROM vw_movimientos_consolidado AS MC
       WHERE MC.usuario_id = $1::UUID
	        AND MC.estado = 1
	        AND MC.deleted_at IS NULL
	        AND MC.transferencia_tipo IS DISTINCT FROM 'interna'
	        AND MC.fecha >= $2::DATE
	        AND MC.fecha < ($2::DATE + INTERVAL '1 month')
       ORDER BY MC.fecha, MC.id
      `,
      [usuarioId, mes],
    );
  }

  async transferencias(
    usuarioId: string,
    mes: string,
  ): Promise<FilaTransferenciaCambio[]> {
    return await this.repository.query(
      `
       SELECT
	        VT.transferencia_id AS "transferenciaId",
	        VT.moneda_origen AS "monedaOrigen",
	        VT.importe_origen::FLOAT8 AS "importeOrigen",
	        VT.moneda_destino AS "monedaDestino",
	        VT.importe_destino::FLOAT8 AS "importeDestino",
	        VT.valor_base_origen::FLOAT8 AS "valorBaseOrigen",
	        VT.valor_base_destino::FLOAT8 AS "valorBaseDestino",
	        VT.marca
       FROM vw_transferencias_cambio AS VT
       WHERE VT.usuario_id = $1::UUID
	        AND VT.fecha >= $2::DATE
	        AND VT.fecha < ($2::DATE + INTERVAL '1 month')
       ORDER BY VT.fecha, VT.transferencia_id
      `,
      [usuarioId, mes],
    );
  }
}
