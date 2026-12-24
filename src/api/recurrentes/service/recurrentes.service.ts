import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PaginationService } from '@/core/services/pagination.service';
import { DefaultPageSize } from '@/shared/utils/constants/querying';
import { BusquedaRecurrenteDto } from '../dto/busqueda.recurrente.dto';
import { TransformDto } from '@/shared/utils';
import { ResponseRecurrenteDto } from '../dto/response/response.recurrente.dto';
import { CacheLecturaService } from '@/shared/cache/cache-lectura.service';
import { registrarDato } from '@/shared/registro/eventos-datos';
import { RecurrenteEntity } from '../entity/recurrente.entity';
import {
  DatosRecurrente,
  RecurrenteInterfaceRepository,
} from '../repository/recurrente.interface.repository';
import {
  RecurrenteErrorMensaje,
  RecurrenteMensaje,
} from '../messages/recurrente.message';
import { CrearRecurrenteDto } from '../dto/create-recurrente.dto';
import { EditarRecurrenteDto } from '../dto/update-recurrente.dto';
import { calcularOcurrencias } from '../domain/ocurrencias';
import { diaEjecucionValido, vigenciaValida } from '../domain/plantilla';
import { hoyCordoba, sumarDias } from '../domain/fechas';

type Plantilla = Omit<DatosRecurrente, 'usuarioId'>;

@Injectable()
export class RecurrentesService {
  private readonly logger = new Logger(RecurrentesService.name, {
    timestamp: true,
  });

  constructor(
    private readonly recurrentes: RecurrenteInterfaceRepository,
    private readonly cache: CacheLecturaService,
    private readonly paginationService: PaginationService,
    @Inject(TransformDto)
    private readonly transform: TransformDto<
      ResponseRecurrenteDto,
      ResponseRecurrenteDto
    >,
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
    const { id } = await this.recurrentes.guardar({ ...plantilla, usuarioId });
    registrarDato('recurrente_creada', usuarioId, id);
    return this.obtener(id, usuarioId);
  }

  async listar(usuarioId: string, param: BusquedaRecurrenteDto) {
    const page = param.page ?? 1;
    const take = param.limit ?? DefaultPageSize.RECURRENTE;
    const skip = this.paginationService.calculateOffset(take, page);
    const [lista, total] = await this.recurrentes.listarPorUsuario(
      usuarioId,
      skip,
      take,
    );
    registrarDato('recurrente_listada', usuarioId);
    return {
      recurrentes: lista.map((r) => this.aRespuesta(r)),
      meta: this.paginationService.createMetaTotal(take, page, total),
    };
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
    await this.recurrentes.actualizar(id, cambios);
    registrarDato('recurrente_actualizada', usuarioId, id);
    return RecurrenteMensaje.ACTUALIZADA;
  }

  /** Borrado lógico: los movimientos ya generados se conservan. */
  async borrar(id: string, usuarioId: string) {
    await this.buscar(id, usuarioId);
    await this.recurrentes.borrar(id);
    registrarDato('recurrente_borrada', usuarioId, id);
    return RecurrenteMensaje.BORRADA;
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
    const usuarios = await this.recurrentes.enTransaccion(async (tx) => {
      const ultimo = await tx.ultimoProceso(!usuarioId);
      const desde = ultimo && ultimo < hoy ? sumarDias(ultimo, 1) : hoy;
      const afectados = new Map<string, number>();
      for (const r of await tx.plantillasActivas(desde, hoy, usuarioId)) {
        const fechas = calcularOcurrencias(r, desde, hoy);
        if (fechas.length === 0) continue;
        const nuevos = await tx.insertarOcurrencias(r, fechas);
        if (nuevos > 0) {
          afectados.set(
            r.usuarioId,
            (afectados.get(r.usuarioId) ?? 0) + nuevos,
          );
        }
      }
      if (!usuarioId) await tx.avanzarUltimoProceso(hoy);
      return afectados;
    });

    for (const [usuario] of usuarios) {
      await this.cache.invalidar(usuario, 'movimientos', 'cuentas');
    }
    const generados = [...usuarios.values()].reduce((a, n) => a + n, 0);
    registrarDato('recurrentes_generados', usuarioId ?? 'tarea');
    return { generados };
  }

  private async buscar(id: string, usuarioId: string) {
    const fila = await this.recurrentes.obtenerPorIdYUsuario(id, usuarioId);
    if (!fila) {
      this.logger.warn(`Plantilla ${id} no encontrada para ${usuarioId}`);
      throw new NotFoundException(RecurrenteErrorMensaje.NO_ENCONTRADA);
    }
    return fila;
  }

  /** Reglas que dependen de varios campos o de la base (dueño de cuenta y categoría). */
  private async validar(p: Plantilla, usuarioId: string) {
    if (!diaEjecucionValido(p.frecuencia, p.diaEjecucion, p.fechaInicio)) {
      throw new BadRequestException(
        p.frecuencia === 'anual'
          ? RecurrenteErrorMensaje.DIA_ANUAL
          : p.frecuencia === 'semanal'
            ? RecurrenteErrorMensaje.DIA_SEMANAL
            : RecurrenteErrorMensaje.DIA_MENSUAL,
      );
    }
    if (!vigenciaValida(p.fechaInicio, p.fechaFin)) {
      throw new BadRequestException(RecurrenteErrorMensaje.FECHA_FIN);
    }
    if (
      !(await this.recurrentes.cuentaActivaDelUsuario(p.cuentaId, usuarioId))
    ) {
      throw new BadRequestException(RecurrenteErrorMensaje.CUENTA_INVALIDA);
    }
    if (
      !(await this.recurrentes.categoriaActivaDelUsuario(
        p.categoriaId,
        usuarioId,
        p.tipo,
      ))
    ) {
      throw new BadRequestException(RecurrenteErrorMensaje.CATEGORIA_INVALIDA);
    }
  }

  private aRespuesta(r: RecurrenteEntity): ResponseRecurrenteDto {
    const visible: ResponseRecurrenteDto = {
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
    return this.transform.transformDtoObject(visible, ResponseRecurrenteDto);
  }
}
