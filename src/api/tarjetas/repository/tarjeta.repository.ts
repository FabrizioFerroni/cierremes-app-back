import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { CompraTarjetaEntity } from '../entity/compra-tarjeta.entity';
import {
  CalendarioResponseDto,
  CompraResponseDto,
  CuotasPorTerminarResponseDto,
} from '../dto/response/tarjeta.response.dto';
import {
  DatosCalendario,
  DatosCompra,
  EstadoCompra,
  TarjetaDelUsuario,
} from '../interfaces/tarjeta.interface';
import { TarjetaInterfaceRepository } from './tarjeta.interface.repository';

@Injectable()
export class TarjetaRepository
  extends BaseAbstractRepository<CompraTarjetaEntity>
  implements TarjetaInterfaceRepository
{
  constructor(
    @InjectRepository(CompraTarjetaEntity)
    private readonly repository: Repository<CompraTarjetaEntity>,
  ) {
    super(repository);
  }

  async tarjetaDelUsuario(
    tarjetaId: string,
    usuarioId: string,
  ): Promise<TarjetaDelUsuario | null> {
    const filas: TarjetaDelUsuario[] = await this.repository.query(
      `
       SELECT
	        CU.tipo
       FROM cuentas AS CU
       WHERE CU.id = $1::UUID
	        AND CU.usuario_id = $2::UUID
	        AND CU.deleted_at IS NULL
       LIMIT 1
      `,
      [tarjetaId, usuarioId],
    );
    return filas[0] ?? null;
  }

  async categoriaDeEgreso(
    categoriaId: string,
    usuarioId: string,
  ): Promise<boolean> {
    const filas: unknown[] = await this.repository.query(
      `
       SELECT
	        1
       FROM categorias AS CA
       WHERE CA.id = $1::UUID
	        AND CA.usuario_id = $2::UUID
	        AND CA.tipo = 'Egreso'
	        AND CA.deleted_at IS NULL
       LIMIT 1
      `,
      [categoriaId, usuarioId],
    );
    return filas.length > 0;
  }

  async crearCompra(usuarioId: string, datos: DatosCompra): Promise<string> {
    return await this.repository.manager.transaction(async (manager) => {
      const [{ periodo }]: { periodo: string }[] = await manager.query(
        `
         SELECT
	          fn_periodo_resumen_tarjeta($1::UUID, $2::DATE)::TEXT AS periodo
        `,
        [datos.tarjetaId, datos.fecha],
      );
      const [{ id: compraId }]: { id: string }[] = await manager.query(
        `
         INSERT INTO compras_tarjeta (
	          usuario_id,
	          tarjeta_id,
	          categoria_id,
	          comercio,
	          fecha,
	          moneda,
	          importe_total,
	          cantidad_cuotas,
	          primer_periodo
         )
         VALUES (
	          $1::UUID,
	          $2::UUID,
	          $3::UUID,
	          $4,
	          $5::DATE,
	          $6,
	          $7::NUMERIC,
	          $8::SMALLINT,
	          $9::DATE
         )
         RETURNING id
        `,
        [
          usuarioId,
          datos.tarjetaId,
          datos.categoriaId,
          datos.comercio.trim(),
          datos.fecha,
          datos.moneda,
          datos.total,
          datos.cantidadCuotas,
          periodo,
        ],
      );

      for (let numero = 1; numero <= datos.cantidadCuotas; numero++) {
        // El vencimiento sale del calendario del período de la cuota; sin
        // calendario, se usa el día 10 del mes siguiente (editable luego).
        const [cuota]: {
          periodo: string;
          vencimiento: string;
          importe: string;
        }[] = await manager.query(
          `
           SELECT
	            PE.periodo::TEXT AS periodo,
	            COALESCE(
	              fn_vencimiento_tarjeta($1::UUID, PE.periodo),
	              (PE.periodo + INTERVAL '1 month 9 days')::DATE
	            )::TEXT AS vencimiento,
	            fn_importe_cuota_tarjeta($3::NUMERIC, $4::SMALLINT, $5::SMALLINT)::TEXT AS importe
           FROM (
	            SELECT
	              ($2::DATE + MAKE_INTERVAL(MONTHS => $5::INT - 1))::DATE AS periodo
           ) AS PE
          `,
          [datos.tarjetaId, periodo, datos.total, datos.cantidadCuotas, numero],
        );
        const [{ id: movimientoId }]: { id: string }[] = await manager.query(
          `
           INSERT INTO movimientos (
	            usuario_id,
	            cuenta_id,
	            categoria_id,
	            tipo,
	            estado,
	            fecha,
	            concepto,
	            importe,
	            moneda
           )
           VALUES (
	            $1::UUID,
	            $2::UUID,
	            $3::UUID,
	            'Egreso',
	            0,
	            $4::DATE,
	            $5,
	            $6::NUMERIC,
	            $7
           )
           RETURNING id
          `,
          [
            usuarioId,
            datos.tarjetaId,
            datos.categoriaId,
            cuota.vencimiento,
            `${datos.comercio.trim()} (cuota ${numero}/${datos.cantidadCuotas})`,
            cuota.importe,
            datos.moneda,
          ],
        );
        await manager.query(
          `
           INSERT INTO cuotas_tarjeta (
	            usuario_id,
	            tarjeta_id,
	            compra_id,
	            movimiento_id,
	            numero,
	            importe,
	            periodo,
	            fecha_vencimiento
           )
           VALUES (
	            $1::UUID,
	            $2::UUID,
	            $3::UUID,
	            $4::UUID,
	            $5::SMALLINT,
	            $6::NUMERIC,
	            $7::DATE,
	            $8::DATE
           )
          `,
          [
            usuarioId,
            datos.tarjetaId,
            compraId,
            movimientoId,
            numero,
            cuota.importe,
            cuota.periodo,
            cuota.vencimiento,
          ],
        );
      }
      return compraId;
    });
  }

  async listarCompras(
    tarjetaId: string,
    usuarioId: string,
  ): Promise<CompraResponseDto[]> {
    return await this.repository.query(
      `
       SELECT
	        CO.id,
	        CO.comercio,
	        TO_CHAR(CO.fecha, 'YYYY-MM-DD') AS fecha,
	        JSON_BUILD_OBJECT(
	          'id', CC.id,
	          'nombre', CC.nombre
	        ) AS categoria,
	        CO.moneda,
	        CO.importe_total::FLOAT8 AS total,
	        CO.cantidad_cuotas,
	        CO.estado,
	        COALESCE((
	          SELECT
	            JSON_AGG(
	              JSON_BUILD_OBJECT(
	                'numero', CU.numero,
	                'importe', CU.importe::FLOAT8,
	                'fecha_vencimiento', TO_CHAR(CU.fecha_vencimiento, 'YYYY-MM-DD'),
	                'estado', CU.estado,
	                'categoria', JSON_BUILD_OBJECT(
	                  'id', CA.id,
	                  'nombre', CA.nombre
	                ),
	                'movimiento', JSON_BUILD_OBJECT(
	                  'id', MO.id,
	                  'importe', MO.importe::FLOAT8,
	                  'fecha', TO_CHAR(MO.fecha, 'YYYY-MM-DD'),
	                  'estado', MO.estado
	                )
	              )
	              ORDER BY CU.numero
	            )
	          FROM cuotas_tarjeta AS CU
	          INNER JOIN movimientos AS MO ON MO.id = CU.movimiento_id
	          INNER JOIN categorias AS CA ON CA.id = MO.categoria_id
	          WHERE CU.compra_id = CO.id
	        ), '[]'::JSON) AS cuotas
       FROM compras_tarjeta AS CO
       INNER JOIN categorias AS CC ON CC.id = CO.categoria_id
       WHERE CO.tarjeta_id = $1::UUID
	        AND CO.usuario_id = $2::UUID
       ORDER BY CO.fecha DESC, CO.created_at DESC
      `,
      [tarjetaId, usuarioId],
    );
  }

  async estadoCompra(
    compraId: string,
    tarjetaId: string,
    usuarioId: string,
  ): Promise<EstadoCompra | null> {
    const filas: EstadoCompra[] = await this.repository.query(
      `
       SELECT
	        CO.estado,
	        (
	          SELECT
	            COUNT(*)::INT
	          FROM cuotas_tarjeta AS CU
	          WHERE CU.compra_id = CO.id
	            AND CU.estado = 'pagada'
	        ) AS "cuotasPagadas"
       FROM compras_tarjeta AS CO
       WHERE CO.id = $1::UUID
	        AND CO.tarjeta_id = $2::UUID
	        AND CO.usuario_id = $3::UUID
       LIMIT 1
      `,
      [compraId, tarjetaId, usuarioId],
    );
    return filas[0] ?? null;
  }

  async anularCompra(compraId: string, usuarioId: string): Promise<void> {
    await this.repository.manager.transaction(async (manager) => {
      await manager.query(
        `
         UPDATE compras_tarjeta AS CO
         SET
	          estado = 'anulada',
	          anulada_en = NOW(),
	          updated_at = NOW()
         WHERE CO.id = $1::UUID
	          AND CO.usuario_id = $2::UUID
        `,
        [compraId, usuarioId],
      );
      // La base da de baja el movimiento de cada cuota pendiente al borrarla.
      await manager.query(
        `
         DELETE FROM cuotas_tarjeta AS CU
         WHERE CU.compra_id = $1::UUID
	          AND CU.usuario_id = $2::UUID
	          AND CU.estado = 'pendiente'
        `,
        [compraId, usuarioId],
      );
    });
  }

  async listarCalendario(
    tarjetaId: string,
    usuarioId: string,
  ): Promise<CalendarioResponseDto[]> {
    return await this.repository.query(
      `
       SELECT
	        TO_CHAR(TC.periodo, 'YYYY-MM') AS periodo,
	        TO_CHAR(TC.fecha_cierre, 'YYYY-MM-DD') AS fecha_cierre,
	        TO_CHAR(TC.fecha_vencimiento, 'YYYY-MM-DD') AS fecha_vencimiento
       FROM tarjetas_calendario AS TC
       WHERE TC.tarjeta_id = $1::UUID
	        AND TC.usuario_id = $2::UUID
       ORDER BY TC.periodo ASC
      `,
      [tarjetaId, usuarioId],
    );
  }

  async guardarCalendario(
    tarjetaId: string,
    usuarioId: string,
    datos: DatosCalendario,
  ): Promise<void> {
    await this.repository.query(
      `
       INSERT INTO tarjetas_calendario (
	        usuario_id,
	        tarjeta_id,
	        periodo,
	        fecha_cierre,
	        fecha_vencimiento
       )
       VALUES ($1::UUID, $2::UUID, $3::DATE, $4::DATE, $5::DATE)
       ON CONFLICT (tarjeta_id, periodo) DO UPDATE
       SET
	        fecha_cierre = EXCLUDED.fecha_cierre,
	        fecha_vencimiento = EXCLUDED.fecha_vencimiento,
	        updated_at = NOW()
      `,
      [
        usuarioId,
        tarjetaId,
        datos.periodo,
        datos.fechaCierre,
        datos.fechaVencimiento,
      ],
    );
  }

  async cuotasPorTerminar(
    usuarioId: string,
  ): Promise<CuotasPorTerminarResponseDto[]> {
    return await this.repository.query(
      `
       SELECT
	        VC.compra_id,
	        JSON_BUILD_OBJECT(
	          'id', CT.id,
	          'nombre', CT.nombre,
	          'moneda', CT.moneda,
	          'tipo', CT.tipo
	        ) AS tarjeta,
	        VC.comercio,
	        VC.moneda,
	        VC.importe_total::FLOAT8 AS total,
	        VC.cuotas_restantes,
	        TO_CHAR(VC.fecha_ultima_cuota, 'YYYY-MM-DD') AS fecha_ultima_cuota
       FROM vw_cuotas_por_terminar AS VC
       INNER JOIN cuentas AS CT ON CT.id = VC.tarjeta_id
       WHERE VC.usuario_id = $1::UUID
       ORDER BY VC.fecha_ultima_cuota ASC, VC.compra_id ASC
      `,
      [usuarioId],
    );
  }
}
