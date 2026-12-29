import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PaginationService } from '@/core/services/pagination.service';
import { DefaultPageSize } from '@/shared/utils/constants/querying';
import { TransformDto } from '@/shared/utils';
import { registrarDato } from '@/shared/registro/eventos-datos';
import { hoyCordoba } from '@/api/recurrentes/domain/fechas';
import { BusquedaPresupuestoDto } from '../dto/busqueda.presupuesto.dto';
import { CrearPresupuestoDto } from '../dto/create-presupuesto.dto';
import { EditarPresupuestoDto } from '../dto/update-presupuesto.dto';
import { ResponsePresupuestoDto } from '../dto/response/response.presupuesto.dto';
import {
  PresupuestoErrorMensaje,
  PresupuestoMensaje,
} from '../messages/presupuesto.message';
import { FilaProgreso } from '../interfaces/presupuesto.interface';
import { PresupuestoInterfaceRepository } from '../repository/presupuesto.interface.repository';
import { mesPresupuestoPorDefecto } from '../domain/periodo-presupuesto';
import { calcularProgreso, umbralParaCopia } from '../domain/progreso';

@Injectable()
export class PresupuestosService {
  private readonly logger = new Logger(PresupuestosService.name, {
    timestamp: true,
  });

  constructor(
    private readonly presupuestos: PresupuestoInterfaceRepository,
    private readonly paginationService: PaginationService,
    @Inject(TransformDto)
    private readonly transform: TransformDto<
      ResponsePresupuestoDto,
      ResponsePresupuestoDto
    >,
  ) {}

  async crear(dto: CrearPresupuestoDto, usuarioId: string) {
    const categoriaId = dto.categoria_id ?? null;
    if (categoriaId) await this.validarCategoria(categoriaId, usuarioId);
    const { id } = await this.presupuestos.guardar({
      usuarioId,
      categoriaId,
      mes: dto.mes,
      importeLimite: dto.importe_limite,
      umbralAviso: umbralParaCopia(dto.umbral_aviso),
    });
    registrarDato('presupuesto_creado', usuarioId, id);
    return PresupuestoMensaje.CREADO;
  }

  async listar(usuarioId: string, param: BusquedaPresupuestoDto) {
    const page = param.page ?? 1;
    const take = param.limit ?? DefaultPageSize.PRESUPUESTO;
    const skip = this.paginationService.calculateOffset(take, page);
    const mes =
      param.mes ??
      mesPresupuestoPorDefecto(
        hoyCordoba(),
        await this.presupuestos.diaInicioMes(usuarioId),
      );
    const [lista, total] = await this.presupuestos.listarProgreso(
      usuarioId,
      mes,
      skip,
      take,
    );
    registrarDato('presupuesto_listado', usuarioId);
    return {
      presupuestos: lista.map((f) => this.aRespuesta(f)),
      meta: this.paginationService.createMetaTotal(take, page, total),
    };
  }

  /** Solo cambian el límite y el umbral; la categoría y el mes no. */
  async actualizar(id: string, dto: EditarPresupuestoDto, usuarioId: string) {
    await this.buscar(id, usuarioId);
    if (dto.importe_limite === undefined && dto.umbral_aviso === undefined) {
      throw new BadRequestException(PresupuestoErrorMensaje.SIN_CAMBIOS);
    }
    await this.presupuestos.actualizar(id, {
      ...(dto.importe_limite !== undefined && {
        importeLimite: dto.importe_limite,
      }),
      ...(dto.umbral_aviso !== undefined && { umbralAviso: dto.umbral_aviso }),
    });
    registrarDato('presupuesto_actualizado', usuarioId, id);
    return PresupuestoMensaje.ACTUALIZADO;
  }

  /** Borrado lógico: el lugar queda libre para crear otro del mismo mes y categoría. */
  async borrar(id: string, usuarioId: string) {
    await this.buscar(id, usuarioId);
    await this.presupuestos.borrar(id);
    registrarDato('presupuesto_borrado', usuarioId, id);
    return PresupuestoMensaje.BORRADO;
  }

  /** Copia los presupuestos del mes anterior sin pisar los existentes. */
  async copiar(mes: string, usuarioId: string) {
    const creados = await this.presupuestos.copiarMesAnterior(usuarioId, mes);
    registrarDato('presupuestos_copiados', usuarioId);
    return { creados };
  }

  private async buscar(id: string, usuarioId: string) {
    const fila = await this.presupuestos.obtenerPorIdYUsuario(id, usuarioId);
    if (!fila) {
      this.logger.warn(`Presupuesto ${id} no encontrado para ${usuarioId}`);
      throw new NotFoundException(PresupuestoErrorMensaje.NO_ENCONTRADO);
    }
    return fila;
  }

  /** Dueño, tipo Egreso, no de sistema y activa (CM018 y CM019 también en la base). */
  private async validarCategoria(categoriaId: string, usuarioId: string) {
    const c = await this.presupuestos.categoriaDelUsuario(
      categoriaId,
      usuarioId,
    );
    if (!c) {
      throw new NotFoundException(
        PresupuestoErrorMensaje.CATEGORIA_NO_ENCONTRADA,
      );
    }
    if (c.tipo !== 'Egreso') {
      throw new BadRequestException(
        PresupuestoErrorMensaje.CATEGORIA_NO_EGRESO,
      );
    }
    if (c.claveSistema === 'transferencia_interna') {
      throw new BadRequestException(PresupuestoErrorMensaje.CATEGORIA_SISTEMA);
    }
    if (c.archivada || c.eliminada) {
      throw new ConflictException(PresupuestoErrorMensaje.CATEGORIA_INACTIVA);
    }
  }

  private aRespuesta(f: FilaProgreso): ResponsePresupuestoDto {
    const progreso = calcularProgreso({
      importeLimite: f.importeLimite,
      importeGastado: f.importeGastado,
      umbralAviso: f.umbralAviso,
    });
    const visible: ResponsePresupuestoDto = {
      id: f.id,
      categoria: f.categoriaId
        ? {
            id: f.categoriaId,
            nombre: f.categoriaNombre ?? '',
            descripcion: f.categoriaDescripcion,
          }
        : null,
      mes: f.mes,
      importeLimite: f.importeLimite,
      umbralAviso: f.umbralAviso,
      importeGastado: f.importeGastado,
      importePendiente: f.importePendiente,
      importeRestante: progreso.importeRestante,
      porcentajeUsado: progreso.porcentajeUsado,
      estado: progreso.estado,
    };
    return this.transform.transformDtoObject(visible, ResponsePresupuestoDto);
  }
}
