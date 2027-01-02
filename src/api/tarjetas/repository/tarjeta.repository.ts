import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { CompraTarjetaEntity } from '../entity/compra-tarjeta.entity';
import {
  CalendarioResponseDto,
  CargoSuscripcionResponseDto,
  CompraResponseDto,
  CuotasPorTerminarResponseDto,
  ResumenResponseDto,
  SuscripcionResponseDto,
} from '../dto/response/tarjeta.response.dto';
import {
  DatosCalendario,
  CuentaDeOrigen,
  DatosCompra,
  DatosPago,
  DatosSuscripcion,
  EstadoCompra,
  ResumenDelUsuario,
  ResumenGenerado,
  TarjetaDelUsuario,
} from '../interfaces/tarjeta.interface';
import { TarjetaErrorMensaje } from '../messages/tarjetas.messages';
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
      await this.anularCompraYCuotas(manager, compraId, usuarioId);
    });
  }

  async anularCompraConNotaCredito(
    compraId: string,
    usuarioId: string,
  ): Promise<void> {
    await this.repository.manager.transaction(async (manager) => {
      // Orden exigido por la base (validaciones diferidas): compra, cuotas
      // pendientes, movimiento de Ingreso y nota de crédito.
      const compra = await this.anularCompraYCuotas(
        manager,
        compraId,
        usuarioId,
      );
      const [categoria]: { id: string }[] = await manager.query(
        `
         SELECT
	          CA.id
         FROM categorias AS CA
         WHERE CA.usuario_id = $1::UUID
	          AND CA.tipo = 'Ingreso'
	          AND CA.archivada_en IS NULL
	          AND CA.deleted_at IS NULL
         ORDER BY CA.created_at, CA.id
         LIMIT 1
        `,
        [usuarioId],
      );
      if (!categoria) {
        throw new BadRequestException(
          TarjetaErrorMensaje.INCOME_CATEGORY_REQUIRED,
        );
      }
      const [movimiento]: { id: string; importe: string }[] =
        await manager.query(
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
           SELECT
	            CO.usuario_id,
	            CO.tarjeta_id,
	            $3::UUID,
	            'Ingreso',
	            1,
	            $2::DATE,
	            'Nota de crédito: ' || CO.comercio,
	            ROUND(SUM(CU.importe), 2),
	            CO.moneda
           FROM compras_tarjeta AS CO
           INNER JOIN cuotas_tarjeta AS CU
	            ON CU.compra_id = CO.id
	            AND CU.estado = 'pagada'
           WHERE CO.id = $1::UUID
           GROUP BY CO.usuario_id, CO.tarjeta_id, CO.comercio, CO.moneda
           RETURNING id, importe::TEXT AS importe
          `,
          [compraId, compra.fecha, categoria.id],
        );
      await manager.query(
        `
         INSERT INTO notas_credito_tarjeta (
	          usuario_id,
	          tarjeta_id,
	          compra_id,
	          movimiento_id,
	          moneda,
	          monto,
	          fecha
         )
         VALUES (
	          $1::UUID,
	          $2::UUID,
	          $3::UUID,
	          $4::UUID,
	          $5::CHAR(3),
	          $6::NUMERIC,
	          $7::DATE
         )
        `,
        [
          usuarioId,
          compra.tarjetaId,
          compraId,
          movimiento.id,
          compra.moneda,
          movimiento.importe,
          compra.fecha,
        ],
      );
    });
  }

  /** Anula la compra activa y sus cuotas pendientes; nunca borra filas. */
  private async anularCompraYCuotas(
    manager: EntityManager,
    compraId: string,
    usuarioId: string,
  ): Promise<{ tarjetaId: string; moneda: string; fecha: string }> {
    // En UPDATE ... RETURNING el driver devuelve [filas, cantidad].
    const [filas]: [
      { tarjetaId: string; moneda: string; fecha: string }[],
      number,
    ] = await manager.query(
      `
         UPDATE compras_tarjeta AS CO
         SET
	          estado = 'anulada',
	          anulada_en = NOW(),
	          updated_at = NOW()
         WHERE CO.id = $1::UUID
	          AND CO.usuario_id = $2::UUID
	          AND CO.estado = 'activa'
         RETURNING
	          CO.tarjeta_id AS "tarjetaId",
	          CO.moneda,
	          CO.anulada_en::DATE::TEXT AS fecha
        `,
      [compraId, usuarioId],
    );
    const compra = filas[0];
    if (!compra) {
      throw new ConflictException(
        TarjetaErrorMensaje.PURCHASE_ALREADY_CANCELED,
      );
    }
    await manager.query(
      `
       UPDATE cuotas_tarjeta AS CU
       SET
	        estado = 'anulada',
	        anulada_en = NOW()
       WHERE CU.compra_id = $1::UUID
	        AND CU.usuario_id = $2::UUID
	        AND CU.estado = 'pendiente'
      `,
      [compraId, usuarioId],
    );
    return compra;
  }

  async crearSuscripcion(
    usuarioId: string,
    datos: DatosSuscripcion,
  ): Promise<string> {
    return await this.repository.manager.transaction(async (manager) => {
      // El período sale del cierre; sin calendario, se usa el día 10 del mes
      // siguiente como vencimiento (igual que las cuotas de compras).
      const [cargo]: { periodo: string; vencimiento: string }[] =
        await manager.query(
          `
           SELECT
	            PE.periodo::TEXT AS periodo,
	            COALESCE(
	              fn_vencimiento_tarjeta($1::UUID, PE.periodo),
	              (PE.periodo + INTERVAL '1 month 9 days')::DATE
	            )::TEXT AS vencimiento
           FROM (
	            SELECT
	              fn_periodo_resumen_tarjeta($1::UUID, $2::DATE) AS periodo
           ) AS PE
          `,
          [datos.tarjetaId, datos.fechaInicio],
        );
      const [{ id: suscripcionId }]: { id: string }[] = await manager.query(
        `
         INSERT INTO suscripciones_tarjeta (
	          usuario_id,
	          tarjeta_id,
	          categoria_id,
	          concepto,
	          moneda,
	          importe,
	          fecha_inicio
         )
         VALUES (
	          $1::UUID,
	          $2::UUID,
	          $3::UUID,
	          $4,
	          $5,
	          $6::NUMERIC,
	          $7::DATE
         )
         RETURNING id
        `,
        [
          usuarioId,
          datos.tarjetaId,
          datos.categoriaId,
          datos.concepto.trim(),
          datos.moneda,
          datos.importe,
          datos.fechaInicio,
        ],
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
          cargo.vencimiento,
          datos.concepto.trim(),
          datos.importe,
          datos.moneda,
        ],
      );
      await manager.query(
        `
         INSERT INTO cargos_suscripcion_tarjeta (
	          usuario_id,
	          tarjeta_id,
	          suscripcion_id,
	          movimiento_id,
	          periodo,
	          fecha_cargo,
	          fecha_vencimiento,
	          importe,
	          moneda
         )
         VALUES (
	          $1::UUID,
	          $2::UUID,
	          $3::UUID,
	          $4::UUID,
	          $5::DATE,
	          $6::DATE,
	          $7::DATE,
	          $8::NUMERIC,
	          $9
         )
        `,
        [
          usuarioId,
          datos.tarjetaId,
          suscripcionId,
          movimientoId,
          cargo.periodo,
          datos.fechaInicio,
          cargo.vencimiento,
          datos.importe,
          datos.moneda,
        ],
      );
      return suscripcionId;
    });
  }

  async listarSuscripciones(
    tarjetaId: string,
    usuarioId: string,
  ): Promise<SuscripcionResponseDto[]> {
    return await this.repository.query(
      `
       SELECT
	        SU.id,
	        SU.concepto,
	        JSON_BUILD_OBJECT(
	          'id', CA.id,
	          'nombre', CA.nombre
	        ) AS categoria,
	        SU.moneda,
	        SU.importe::FLOAT8 AS importe,
	        TO_CHAR(SU.fecha_inicio, 'YYYY-MM-DD') AS fecha_inicio,
	        SU.estado
       FROM suscripciones_tarjeta AS SU
       INNER JOIN categorias AS CA ON CA.id = SU.categoria_id
       WHERE SU.tarjeta_id = $1::UUID
	        AND SU.usuario_id = $2::UUID
       ORDER BY SU.created_at, SU.id
      `,
      [tarjetaId, usuarioId],
    );
  }

  async suscripcionExiste(
    suscripcionId: string,
    tarjetaId: string,
    usuarioId: string,
  ): Promise<boolean> {
    const filas: unknown[] = await this.repository.query(
      `
       SELECT
	        1
       FROM suscripciones_tarjeta AS SU
       WHERE SU.id = $1::UUID
	        AND SU.tarjeta_id = $2::UUID
	        AND SU.usuario_id = $3::UUID
       LIMIT 1
      `,
      [suscripcionId, tarjetaId, usuarioId],
    );
    return filas.length > 0;
  }

  async listarCargos(
    suscripcionId: string,
    usuarioId: string,
  ): Promise<CargoSuscripcionResponseDto[]> {
    return await this.repository.query(
      `
       SELECT
	        TO_CHAR(CS.periodo, 'YYYY-MM-DD') AS periodo,
	        TO_CHAR(CS.fecha_vencimiento, 'YYYY-MM-DD') AS fecha_vencimiento,
	        CS.moneda,
	        CS.importe::FLOAT8 AS importe,
	        JSON_BUILD_OBJECT(
	          'id', MO.id,
	          'importe', MO.importe::FLOAT8,
	          'fecha', TO_CHAR(MO.fecha, 'YYYY-MM-DD'),
	          'estado', MO.estado
	        ) AS movimiento
       FROM cargos_suscripcion_tarjeta AS CS
       INNER JOIN movimientos AS MO ON MO.id = CS.movimiento_id
       WHERE CS.suscripcion_id = $1::UUID
	        AND CS.usuario_id = $2::UUID
       ORDER BY CS.periodo
      `,
      [suscripcionId, usuarioId],
    );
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

  async resumenDelUsuario(
    resumenId: string,
    tarjetaId: string,
    usuarioId: string,
  ): Promise<ResumenDelUsuario | null> {
    const filas: ResumenDelUsuario[] = await this.repository.query(
      `
       SELECT
	        RE.estado,
	        TO_CHAR(RE.fecha_cierre, 'YYYY-MM-DD') AS "fechaCierre",
	        (
	          RE.saldo_cierre_usd - COALESCE((
	            SELECT
	              SUM(PT.importe_aplicado)
	            FROM pagos_tarjeta AS PT
	            WHERE PT.resumen_id = RE.id
	              AND PT.moneda_aplicada = 'USD'
	          ), 0)
	        )::FLOAT8 AS "pendienteUsd"
       FROM resumenes_tarjeta AS RE
       WHERE RE.id = $1::UUID
	        AND RE.tarjeta_id = $2::UUID
	        AND RE.usuario_id = $3::UUID
       LIMIT 1
      `,
      [resumenId, tarjetaId, usuarioId],
    );
    return filas[0] ?? null;
  }

  async cuentaDeOrigen(
    cuentaId: string,
    usuarioId: string,
  ): Promise<CuentaDeOrigen | null> {
    const filas: CuentaDeOrigen[] = await this.repository.query(
      `
       SELECT
	        CU.tipo,
	        CU.moneda
       FROM cuentas AS CU
       WHERE CU.id = $1::UUID
	        AND CU.usuario_id = $2::UUID
	        AND CU.deleted_at IS NULL
       LIMIT 1
      `,
      [cuentaId, usuarioId],
    );
    return filas[0] ?? null;
  }

  async registrarPago(usuarioId: string, datos: DatosPago): Promise<string> {
    return await this.repository.manager.transaction(async (manager) => {
      const insertarPata = async (
        cuentaId: string,
        importe: number,
        moneda: string,
      ): Promise<string> => {
        const [{ id }]: { id: string }[] = await manager.query(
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
	            NULL,
	            'pago_tarjeta',
	            1,
	            $3::DATE,
	            'Pago de tarjeta',
	            $4::NUMERIC,
	            $5
           )
           RETURNING id
          `,
          [usuarioId, cuentaId, datos.fecha, importe, moneda],
        );
        return id;
      };
      const movimientoOrigenId = await insertarPata(
        datos.cuentaOrigenId,
        datos.importePagado,
        datos.monedaOrigen,
      );
      const movimientoTarjetaId = await insertarPata(
        datos.tarjetaId,
        datos.importeAplicado,
        datos.monedaAplicada,
      );
      const [{ id: pagoId }]: { id: string }[] = await manager.query(
        `
         INSERT INTO pagos_tarjeta (
	          usuario_id,
	          tarjeta_id,
	          resumen_id,
	          cuenta_origen_id,
	          movimiento_origen_id,
	          movimiento_tarjeta_id,
	          fecha,
	          moneda_origen,
	          importe_pagado,
	          moneda_aplicada,
	          importe_aplicado,
	          tipo_cambio,
	          fecha_tipo_cambio
         )
         VALUES (
	          $1::UUID,
	          $2::UUID,
	          $3::UUID,
	          $4::UUID,
	          $5::UUID,
	          $6::UUID,
	          $7::DATE,
	          $8::CHAR(3),
	          $9::NUMERIC,
	          $10::CHAR(3),
	          $11::NUMERIC,
	          $12::NUMERIC,
	          CASE
	            WHEN $8::CHAR(3) <> $10::CHAR(3) OR $12::NUMERIC <> 1 THEN $7::DATE
	          END
         )
         RETURNING id
        `,
        [
          usuarioId,
          datos.tarjetaId,
          datos.resumenId,
          datos.cuentaOrigenId,
          movimientoOrigenId,
          movimientoTarjetaId,
          datos.fecha,
          datos.monedaOrigen,
          datos.importePagado,
          datos.monedaAplicada,
          datos.importeAplicado,
          datos.tipoCambio,
        ],
      );
      // pagos_ars / pagos_usd suman lo que salió de las cuentas de origen;
      // el estado sale de lo aplicado a la deuda de cada moneda.
      await manager.query(
        `
         UPDATE resumenes_tarjeta AS RE
         SET
	          pagos_ars = RE.pagos_ars + CASE WHEN $2::TEXT = 'ARS' THEN $3::NUMERIC ELSE 0 END,
	          pagos_usd = RE.pagos_usd + CASE WHEN $2::TEXT = 'USD' THEN $3::NUMERIC ELSE 0 END,
	          estado = CASE
	            WHEN RE.estado = 'abierto' THEN RE.estado
	            WHEN AP.aplicado_ars >= RE.saldo_cierre_ars
	              AND AP.aplicado_usd >= RE.saldo_cierre_usd THEN 'pagado'
	            ELSE 'parcial'
	          END
         FROM (
	          SELECT
	            COALESCE(SUM(PT.importe_aplicado) FILTER (WHERE PT.moneda_aplicada = 'ARS'), 0) AS aplicado_ars,
	            COALESCE(SUM(PT.importe_aplicado) FILTER (WHERE PT.moneda_aplicada = 'USD'), 0) AS aplicado_usd
	          FROM pagos_tarjeta AS PT
	          WHERE PT.resumen_id = $1::UUID
         ) AS AP
         WHERE RE.id = $1::UUID
        `,
        [datos.resumenId, datos.monedaOrigen, datos.importePagado],
      );
      return pagoId;
    });
  }

  async generarResumen(
    usuarioId: string,
    tarjetaId: string,
    periodo: string,
  ): Promise<ResumenGenerado | null> {
    return await this.repository.manager.transaction(async (manager) => {
      const existentes: { id: string }[] = await manager.query(
        `
       SELECT
	        RE.id
       FROM resumenes_tarjeta AS RE
       WHERE RE.tarjeta_id = $1::UUID
	        AND RE.usuario_id = $2::UUID
	        AND RE.periodo = $3::DATE
       LIMIT 1
      `,
        [tarjetaId, usuarioId, periodo],
      );
      if (existentes[0]) return { id: existentes[0].id, creado: false };
      const creados: { id: string }[] = await manager.query(
        `
       INSERT INTO resumenes_tarjeta (
	        usuario_id,
	        tarjeta_id,
	        periodo,
	        fecha_cierre,
	        fecha_vencimiento,
	        estado,
	        saldo_anterior,
	        consumos_ars,
	        consumos_usd,
	        suscripciones_ars,
	        suscripciones_usd,
	        cuotas_ars,
	        cuotas_usd,
	        saldo_cierre_ars,
	        saldo_cierre_usd
       )
       SELECT
	        CA.usuario_id,
	        CA.tarjeta_id,
	        CA.periodo,
	        CA.fecha_cierre,
	        CA.fecha_vencimiento,
	        'cerrado',
	        AN.saldo,
	        CU.consumos_ars,
	        CU.consumos_usd,
	        SU.suscripciones_ars,
	        SU.suscripciones_usd,
	        CU.cuotas_ars,
	        CU.cuotas_usd,
	        AN.saldo + CU.consumos_ars + CU.cuotas_ars + SU.suscripciones_ars,
	        CU.consumos_usd + CU.cuotas_usd + SU.suscripciones_usd
       FROM tarjetas_calendario AS CA
       CROSS JOIN LATERAL (
	        SELECT
	          COALESCE(SUM(RA.saldo_cierre_ars - RA.pagos_ars), 0) AS saldo
	        FROM resumenes_tarjeta AS RA
	        WHERE RA.tarjeta_id = CA.tarjeta_id
	          AND RA.periodo = (CA.periodo - INTERVAL '1 month')::DATE
       ) AS AN
       CROSS JOIN LATERAL (
	        SELECT
	          COALESCE(SUM(QU.importe) FILTER (WHERE CT.moneda = 'ARS' AND CT.cantidad_cuotas = 1), 0) AS consumos_ars,
	          COALESCE(SUM(QU.importe) FILTER (WHERE CT.moneda = 'USD' AND CT.cantidad_cuotas = 1), 0) AS consumos_usd,
	          COALESCE(SUM(QU.importe) FILTER (WHERE CT.moneda = 'ARS' AND CT.cantidad_cuotas > 1), 0) AS cuotas_ars,
	          COALESCE(SUM(QU.importe) FILTER (WHERE CT.moneda = 'USD' AND CT.cantidad_cuotas > 1), 0) AS cuotas_usd
	        FROM cuotas_tarjeta AS QU
	        INNER JOIN compras_tarjeta AS CT ON CT.id = QU.compra_id
	        WHERE QU.tarjeta_id = CA.tarjeta_id
	          AND QU.periodo = CA.periodo
	          AND QU.estado <> 'anulada'
       ) AS CU
       CROSS JOIN LATERAL (
	        SELECT
	          COALESCE(SUM(CS.importe) FILTER (WHERE CS.moneda = 'ARS'), 0) AS suscripciones_ars,
	          COALESCE(SUM(CS.importe) FILTER (WHERE CS.moneda = 'USD'), 0) AS suscripciones_usd
	        FROM cargos_suscripcion_tarjeta AS CS
	        WHERE CS.tarjeta_id = CA.tarjeta_id
	          AND CS.periodo = CA.periodo
	          AND CS.estado <> 'anulado'
       ) AS SU
       WHERE CA.tarjeta_id = $1::UUID
	        AND CA.usuario_id = $2::UUID
	        AND CA.periodo = $3::DATE
       ON CONFLICT (tarjeta_id, periodo) DO NOTHING
       RETURNING id
      `,
        [tarjetaId, usuarioId, periodo],
      );
      if (creados[0]) return { id: creados[0].id, creado: true };
      const [existente]: { id: string }[] = await manager.query(
        `
       SELECT
	        RE.id
       FROM resumenes_tarjeta AS RE
       WHERE RE.tarjeta_id = $1::UUID
	        AND RE.periodo = $2::DATE
       LIMIT 1
      `,
        [tarjetaId, periodo],
      );
      return existente ? { id: existente.id, creado: false } : null;
    });
  }

  async resumenesDeTarjeta(
    tarjetaId: string,
    usuarioId: string,
  ): Promise<ResumenResponseDto[]> {
    return await this.repository.query(
      `
       SELECT
	        RE.id,
	        TO_CHAR(RE.periodo, 'YYYY-MM') AS periodo,
	        TO_CHAR(RE.fecha_cierre, 'YYYY-MM-DD') AS fecha_cierre,
	        TO_CHAR(RE.fecha_vencimiento, 'YYYY-MM-DD') AS fecha_vencimiento,
	        RE.saldo_anterior::FLOAT8 AS saldo_anterior,
	        RE.consumos_ars::FLOAT8 AS consumos_ars,
	        RE.cuotas_ars::FLOAT8 AS cuotas_ars,
	        RE.suscripciones_ars::FLOAT8 AS suscripciones_ars,
	        RE.pagos_ars::FLOAT8 AS pagos_ars,
	        RE.saldo_cierre_ars::FLOAT8 AS saldo_cierre_ars,
	        RE.saldo_cierre_usd::FLOAT8 AS saldo_cierre_usd,
	        RE.estado
       FROM resumenes_tarjeta AS RE
       WHERE RE.tarjeta_id = $1::UUID
	        AND RE.usuario_id = $2::UUID
       ORDER BY RE.periodo DESC
      `,
      [tarjetaId, usuarioId],
    );
  }

  async detalleResumen(
    resumenId: string,
    tarjetaId: string,
    usuarioId: string,
  ): Promise<ResumenResponseDto | null> {
    const filas: ResumenResponseDto[] = await this.repository.query(
      `
       SELECT
	        RE.id,
	        TO_CHAR(RE.periodo, 'YYYY-MM') AS periodo,
	        TO_CHAR(RE.fecha_cierre, 'YYYY-MM-DD') AS fecha_cierre,
	        TO_CHAR(RE.fecha_vencimiento, 'YYYY-MM-DD') AS fecha_vencimiento,
	        RE.saldo_anterior::FLOAT8 AS saldo_anterior,
	        RE.consumos_ars::FLOAT8 AS consumos_ars,
	        RE.cuotas_ars::FLOAT8 AS cuotas_ars,
	        RE.suscripciones_ars::FLOAT8 AS suscripciones_ars,
	        RE.pagos_ars::FLOAT8 AS pagos_ars,
	        RE.saldo_cierre_ars::FLOAT8 AS saldo_cierre_ars,
	        RE.saldo_cierre_usd::FLOAT8 AS saldo_cierre_usd,
	        RE.estado
       FROM resumenes_tarjeta AS RE
       WHERE RE.tarjeta_id = $1::UUID
	        AND RE.usuario_id = $2::UUID
	        AND RE.id = $3::UUID
       LIMIT 1
      `,
      [tarjetaId, usuarioId, resumenId],
    );
    return filas[0] ?? null;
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
