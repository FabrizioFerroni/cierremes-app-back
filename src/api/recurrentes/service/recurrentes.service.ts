import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { CacheLecturaService } from '@/shared/cache/cache-lectura.service';
import { registrarDato } from '@/shared/registro/eventos-datos';
import { RecurrenteEntity } from '../entity/recurrente.entity';
import { CrearRecurrenteDto } from '../dto/create-recurrente.dto';
import { EditarRecurrenteDto } from '../dto/update-recurrente.dto';
import { calcularOcurrencias } from '../domain/ocurrencias';
import { diaEjecucionValido, vigenciaValida } from '../domain/plantilla';
import { ID_PROCESO_RECURRENTES } from '../domain/proceso';
import { hoyCordoba, sumarDias } from '../domain/fechas';

const MENSAJE_NO_ENCONTRADA = 'No se ha encontrado la plantilla recurrente.';

type Plantilla = Omit<
  RecurrenteEntity,
  'id' | 'usuarioId' | 'createdAt' | 'updatedAt' | 'deletedAt'
>;

@Injectable()
export class RecurrentesService {
  private readonly logger = new Logger(RecurrentesService.name, {
    timestamp: true,
  });

  constructor(
    @InjectRepository(RecurrenteEntity)
    private readonly recurrentes: Repository<RecurrenteEntity>,
    private readonly dataSource: DataSource,
    private readonly cache: CacheLecturaService,
  ) {}

  async crear(dto: CrearRecurrenteDto, usuarioId: string) {
    const plantilla: Plantilla = {
      cuentaId: dto.cuenta_id,
      categoriaId: dto.categoria_id,
      tipo: dto.tipo,
      concepto: dto.concepto,
      importe: dto.importe,
      frecuencia: dto.frecuencia,
      diaEjecucion: dto.dia_ejecucion,
      fechaInicio: dto.fecha_inicio,
      fechaFin: dto.fecha_fin ?? null,
      estado: dto.estado ?? 'activa',
    };
    await this.validar(plantilla, usuarioId);
    const { id } = await this.recurrentes.save({ ...plantilla, usuarioId });
    registrarDato('recurrente_creada', usuarioId, id);
    return this.obtener(id, usuarioId);
  }

  async listar(usuarioId: string) {
    const lista = await this.recurrentes.find({
      where: { usuarioId },
      order: { fechaInicio: 'ASC', concepto: 'ASC' },
    });
    registrarDato('recurrente_listada', usuarioId);
    return lista.map((r) => this.aRespuesta(r));
  }

  async obtener(id: string, usuarioId: string) {
    return this.aRespuesta(await this.buscar(id, usuarioId));
  }

  /**
   * Edita la plantilla. Solo afecta ocurrencias futuras: los movimientos ya
   * generados guardan su propia copia de los datos.
   */
  async actualizar(id: string, dto: EditarRecurrenteDto, usuarioId: string) {
    const actual = await this.buscar(id, usuarioId);
    const cambios: Partial<Plantilla> = {
      ...(dto.cuenta_id !== undefined && { cuentaId: dto.cuenta_id }),
      ...(dto.categoria_id !== undefined && { categoriaId: dto.categoria_id }),
      ...(dto.tipo !== undefined && { tipo: dto.tipo }),
      ...(dto.concepto !== undefined && { concepto: dto.concepto }),
      ...(dto.importe !== undefined && { importe: dto.importe }),
      ...(dto.frecuencia !== undefined && { frecuencia: dto.frecuencia }),
      ...(dto.dia_ejecucion !== undefined && {
        diaEjecucion: dto.dia_ejecucion,
      }),
      ...(dto.fecha_inicio !== undefined && { fechaInicio: dto.fecha_inicio }),
      ...(dto.fecha_fin !== undefined && { fechaFin: dto.fecha_fin }),
      ...(dto.estado !== undefined && { estado: dto.estado }),
    };
    await this.validar({ ...actual, ...cambios }, usuarioId);
    await this.recurrentes.update(id, cambios);
    registrarDato('recurrente_actualizada', usuarioId, id);
    return this.obtener(id, usuarioId);
  }

  /** Borrado lógico: los movimientos ya generados se conservan. */
  async borrar(id: string, usuarioId: string) {
    await this.buscar(id, usuarioId);
    await this.recurrentes.softDelete(id);
    registrarDato('recurrente_borrada', usuarioId, id);
    return 'Se ha borrado la plantilla con éxito';
  }

  /**
   * Genera los movimientos pendientes de las plantillas activas hasta `hoy`
   * ('YYYY-MM-DD'). Es lo que corre la tarea diaria para todos los usuarios;
   * con `usuarioId` corre a pedido solo para sus plantillas y no avanza el
   * último día procesado. Idempotente: la base impide repetir una ocurrencia.
   *
   * El rango va desde el día siguiente al último proceso hasta `hoy`. En la
   * primera corrida, o si ya se procesó ese día, solo `hoy`. Las plantillas
   * con cuenta o categoría archivada o borrada se saltan, sin reintento.
   */
  async generar(hoy: string = hoyCordoba(), usuarioId?: string) {
    const usuarios = await this.dataSource.transaction(async (tx) => {
      const [{ ultimo }] = await tx.query(
        `SELECT ultimo_proceso::text AS ultimo FROM procesos_recurrentes
          WHERE id = $1 ${usuarioId ? '' : 'FOR UPDATE'}`,
        [ID_PROCESO_RECURRENTES],
      );
      const desde = ultimo && ultimo < hoy ? sumarDias(ultimo, 1) : hoy;
      const afectados = await this.generarRango(tx, desde, hoy, usuarioId);
      if (!usuarioId) {
        await tx.query(
          `UPDATE procesos_recurrentes
              SET ultimo_proceso = GREATEST(COALESCE(ultimo_proceso, $1::date), $1::date),
                  actualizado_en = now()
            WHERE id = $2::uuid`,
          [hoy, ID_PROCESO_RECURRENTES],
        );
      }
      return afectados;
    });

    for (const [usuario] of usuarios) {
      await this.cache.invalidar(usuario, 'movimientos', 'cuentas');
    }
    const generados = [...usuarios.values()].reduce((a, n) => a + n, 0);
    registrarDato('recurrentes_generados', usuarioId ?? 'tarea');
    return { generados };
  }

  /** Inserta las ocurrencias del rango; devuelve cuántas por usuario. */
  private async generarRango(
    tx: EntityManager,
    desde: string,
    hasta: string,
    usuarioId?: string,
  ) {
    const filas: RecurrenteEntity[] = await tx.query(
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
    );

    const porUsuario = new Map<string, number>();
    for (const r of filas) {
      const fechas = calcularOcurrencias(r, desde, hasta);
      if (fechas.length === 0) continue;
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
      if (nuevos.length > 0) {
        porUsuario.set(
          r.usuarioId,
          (porUsuario.get(r.usuarioId) ?? 0) + nuevos.length,
        );
      }
    }
    return porUsuario;
  }

  private async buscar(id: string, usuarioId: string) {
    const fila = await this.recurrentes.findOne({
      where: { id, usuarioId },
    });
    if (!fila) {
      this.logger.warn(`Plantilla ${id} no encontrada para ${usuarioId}`);
      throw new NotFoundException(MENSAJE_NO_ENCONTRADA);
    }
    return fila;
  }

  /** Reglas que dependen de varios campos o de la base (dueño de cuenta y categoría). */
  private async validar(p: Plantilla, usuarioId: string) {
    if (!diaEjecucionValido(p.frecuencia, p.diaEjecucion, p.fechaInicio)) {
      throw new BadRequestException(
        p.frecuencia === 'anual'
          ? 'dia_ejecucion debe coincidir con el día de fecha_inicio'
          : p.frecuencia === 'semanal'
            ? 'dia_ejecucion debe estar entre 1 (lunes) y 7 (domingo)'
            : 'dia_ejecucion debe estar entre 1 y 31',
      );
    }
    if (!vigenciaValida(p.fechaInicio, p.fechaFin)) {
      throw new BadRequestException(
        'fecha_fin no puede ser anterior a fecha_inicio',
      );
    }
    const cuenta = await this.dataSource.query(
      `SELECT 1 FROM cuentas
        WHERE id = $1 AND usuario_id = $2
          AND deleted_at IS NULL AND archivada_en IS NULL`,
      [p.cuentaId, usuarioId],
    );
    if (cuenta.length === 0) {
      throw new BadRequestException(
        'cuenta_id no corresponde a una cuenta activa del usuario',
      );
    }
    const categoria = await this.dataSource.query(
      `SELECT 1 FROM categorias
        WHERE id = $1 AND usuario_id = $2 AND tipo = $3
          AND clave_sistema IS NULL
          AND deleted_at IS NULL AND archivada_en IS NULL`,
      [p.categoriaId, usuarioId, p.tipo],
    );
    if (categoria.length === 0) {
      throw new BadRequestException(
        'categoria_id no corresponde a una categoría activa del usuario para ese tipo',
      );
    }
  }

  private aRespuesta(r: RecurrenteEntity) {
    return {
      id: r.id,
      concepto: r.concepto,
      tipo: r.tipo,
      importe: r.importe,
      categoriaId: r.categoriaId,
      cuentaId: r.cuentaId,
      frecuencia: r.frecuencia,
      diaEjecucion: r.diaEjecucion,
      fechaInicio: r.fechaInicio,
      fechaFin: r.fechaFin,
      estado: r.estado,
    };
  }
}
