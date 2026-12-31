import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConciliacionResumenEntity } from '../entity/conciliacion-resumen.entity';
import {
  ConciliacionCreada,
  DatosConciliacion,
  ResumenParaConciliar,
} from '../interfaces/conciliacion.interface';
import { LineaSistema } from '../types/conciliacion.type';
import { ArchivoVigente } from './archivo-conciliacion.repository';
import { ConciliacionInterfaceRepository } from './conciliacion.interface.repository';

@Injectable()
export class ConciliacionRepository extends ConciliacionInterfaceRepository {
  constructor(
    @InjectRepository(ConciliacionResumenEntity)
    private readonly repository: Repository<ConciliacionResumenEntity>,
  ) {
    super(repository);
  }

  async resumenParaConciliar(
    resumenId: string,
    tarjetaId: string,
    usuarioId: string,
  ): Promise<ResumenParaConciliar | null> {
    const filas: ResumenParaConciliar[] = await this.repository.query(
      `
       SELECT
	        TO_CHAR(RE.periodo, 'YYYY-MM-DD') AS periodo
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

  async conciliacionDeResumen(resumenId: string): Promise<string | null> {
    const filas: { id: string }[] = await this.repository.query(
      `
       SELECT
	        CR.id
       FROM conciliaciones_resumen AS CR
       WHERE CR.resumen_id = $1::UUID
       LIMIT 1
      `,
      [resumenId],
    );
    return filas[0]?.id ?? null;
  }

  async lineasDelSistema(
    usuarioId: string,
    tarjetaId: string,
    periodo: string,
  ): Promise<LineaSistema[]> {
    return await this.repository.query(
      `
       SELECT
	        QU.id,
	        TO_CHAR(CT.fecha, 'YYYY-MM-DD') AS fecha,
	        CASE
	          WHEN CT.cantidad_cuotas = 1 THEN CT.comercio
	          ELSE CT.comercio || ' ' || QU.numero || '/' || CT.cantidad_cuotas
	        END AS comercio,
	        QU.importe::FLOAT8 AS monto,
	        CASE
	          WHEN CT.cantidad_cuotas = 1 THEN 'consumo'
	          ELSE 'cuota'
	        END AS origen
       FROM cuotas_tarjeta AS QU
       INNER JOIN compras_tarjeta AS CT ON CT.id = QU.compra_id
       WHERE QU.tarjeta_id = $1::UUID
	        AND QU.usuario_id = $2::UUID
	        AND QU.periodo = $3::DATE
	        AND QU.estado <> 'anulada'
	        AND CT.moneda = 'ARS'
       UNION ALL
       SELECT
	        CS.id,
	        TO_CHAR(CS.fecha_cargo, 'YYYY-MM-DD') AS fecha,
	        SU.concepto AS comercio,
	        CS.importe::FLOAT8 AS monto,
	        'consumo' AS origen
       FROM cargos_suscripcion_tarjeta AS CS
       INNER JOIN suscripciones_tarjeta AS SU ON SU.id = CS.suscripcion_id
       WHERE CS.tarjeta_id = $1::UUID
	        AND CS.usuario_id = $2::UUID
	        AND CS.periodo = $3::DATE
	        AND CS.estado <> 'anulado'
	        AND CS.moneda = 'ARS'
       ORDER BY fecha, monto, id
      `,
      [tarjetaId, usuarioId, periodo],
    );
  }

  async crearConciliacion(
    datos: DatosConciliacion,
  ): Promise<ConciliacionCreada> {
    return await this.repository.manager.transaction(async (manager) => {
      const creadas: { id: string }[] = await manager.query(
        `
       INSERT INTO conciliaciones_resumen (
	        usuario_id,
	        tarjeta_id,
	        resumen_id,
	        formato,
	        nombre_archivo,
	        tamano_bytes,
	        archivo_ruta
       )
       VALUES ($1::UUID, $2::UUID, $3::UUID, $4, $5, $6::INT, $7)
       ON CONFLICT (resumen_id) DO NOTHING
       RETURNING id
        `,
        [
          datos.usuarioId,
          datos.tarjetaId,
          datos.resumenId,
          datos.formato,
          datos.nombreArchivo,
          datos.tamanoBytes,
          datos.archivoRuta,
        ],
      );
      if (!creadas[0]) {
        const [existente]: { id: string }[] = await manager.query(
          `
       SELECT
	        CR.id
       FROM conciliaciones_resumen AS CR
       WHERE CR.resumen_id = $1::UUID
       LIMIT 1
          `,
          [datos.resumenId],
        );
        return { id: existente.id, creada: false };
      }
      const conciliacionId = creadas[0].id;
      for (const [orden, dif] of datos.diferencias.entries()) {
        const linea = 'linea_resumen' in dif ? dif.linea_resumen : null;
        await manager.query(
          `
       INSERT INTO diferencias_conciliacion_resumen (
	        conciliacion_id,
	        orden,
	        tipo,
	        linea_fecha,
	        linea_comercio,
	        linea_monto,
	        linea_sistema_id,
	        monto_resumen,
	        monto_sistema,
	        fecha_resumen,
	        fecha_sistema
       )
       VALUES (
	        $1::UUID,
	        $2::INT,
	        $3,
	        $4::DATE,
	        $5,
	        $6::NUMERIC,
	        $7::UUID,
	        $8::NUMERIC,
	        $9::NUMERIC,
	        $10::DATE,
	        $11::DATE
       )
          `,
          [
            conciliacionId,
            orden,
            dif.tipo,
            linea?.fecha ?? null,
            linea?.comercio ?? null,
            linea?.monto ?? null,
            'linea_sistema_id' in dif ? dif.linea_sistema_id : null,
            'monto_resumen' in dif ? dif.monto_resumen : null,
            'monto_sistema' in dif ? dif.monto_sistema : null,
            'fecha_resumen' in dif ? dif.fecha_resumen : null,
            'fecha_sistema' in dif ? dif.fecha_sistema : null,
          ],
        );
      }
      return { id: conciliacionId, creada: true };
    });
  }

  async listarArchivosVigentes(): Promise<ArchivoVigente[]> {
    return await this.repository.query(
      `
       SELECT
	        CR.id,
	        CR.archivo_ruta AS ruta,
	        CR.created_at AS "creadaEn"
       FROM conciliaciones_resumen AS CR
       WHERE CR.archivo_ruta IS NOT NULL
       ORDER BY CR.created_at
      `,
    );
  }

  async marcarArchivoEliminado(id: string, eliminadoEn: Date): Promise<void> {
    await this.repository.query(
      `
       UPDATE conciliaciones_resumen
       SET
	        archivo_ruta = NULL,
	        archivo_eliminado_en = $2::TIMESTAMPTZ
       WHERE id = $1::UUID
      `,
      [id, eliminadoEn],
    );
  }
}
