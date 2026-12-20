import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { MovimientoInterfaceRepository } from '../repository/movimiento.interface.repository';
import { TransformDto } from '@/shared/utils';
import { MovimientoEntity } from '../entity/movimientos.entity';
import { ResponseMovimientoDto } from '../dto/response/response.movimiento.dto';
import { UsuarioService } from '@/api/usuario/service/usuario.service';
import { PaginationService } from '@/core/services/pagination.service';
import { PaginationDto } from '@/shared/utils/dtos/pagination.dto';
import { DefaultPageSize } from '@/shared/utils/constants/querying';
import {
  MovimientoErrorMensaje,
  MovimientoMensaje,
} from '../messages/movimientos.messages';
import { AgregarMovimientoDto } from '../dto/create.dto';
import { EditarMovimientoDto } from '../dto/update.dto';

import {
  DatosMovimiento,
  TransaccionMovimientos,
  UnidadDeTrabajoMovimientos,
} from '../repository/movimientos.unit-of-work';
import { CacheLecturaService } from '@/shared/cache/cache-lectura.service';
import { registrarDato } from '@/shared/registro/eventos-datos';

@Injectable()
export class MovimientosService {
  private readonly logger = new Logger(MovimientosService.name, {
    timestamp: true,
  });

  constructor(
    @Inject(MovimientoInterfaceRepository)
    private readonly movimientoRepository: MovimientoInterfaceRepository,
    @Inject(TransformDto)
    private readonly transform: TransformDto<
      MovimientoEntity,
      ResponseMovimientoDto
    >,
    @Inject(UsuarioService)
    private readonly usuarioServicio: UsuarioService,
    private readonly paginationService: PaginationService,
    private readonly unidadDeTrabajo: UnidadDeTrabajoMovimientos,
    private readonly cache: CacheLecturaService,
  ) {}

  async findAll(usuario_id: string, param: PaginationDto) {
    const { page, limit } = param;

    const take = limit ?? DefaultPageSize.MOVEMENT;
    const skip = this.paginationService.calculateOffset(limit, page);

    await this.usuarioServicio.findOne(usuario_id);

    const listado = await this.cache.leer(
      'movimientos',
      usuario_id,
      `lista:${page}:${limit}`,
      async () => {
        const [data, count] =
          await this.movimientoRepository.obtenerTodosPorUsuario(
            usuario_id,
            skip,
            take,
          );

        const movimientos = this.transform.transformDtoArray(
          data,
          ResponseMovimientoDto,
        );

        const meta = this.paginationService.createMeta(limit, page, count);

        return { movimientos, meta };
      },
    );
    registrarDato('movimiento_listado', usuario_id);
    return listado;
  }

  async getById(id: string, usuario_id: string) {
    const movimiento = await this.movimientoRepository.obtenerPorIdYUserId(
      id,
      usuario_id,
    );

    if (!movimiento) {
      this.logger.warn(`Movimiento ${id} no encontrado para ${usuario_id}`);
      throw new NotFoundException(MovimientoErrorMensaje.MOVEMENT_NOT_FOUND);
    }

    return this.transform.transformDtoObject(movimiento, ResponseMovimientoDto);
  }

  async create(dto: AgregarMovimientoDto, usuario_id: string) {
    const { categoria_id, cuenta_id, ...resto } = dto;
    const datos = {
      ...resto,
      categoriaId: categoria_id,
      cuentaId: cuenta_id,
    };

    let nuevo: string;
    await this.unidadDeTrabajo.ejecutar(async (tx) => {
      await this.validar(tx, datos, usuario_id);
      nuevo = await tx.crear(usuario_id, datos);
    });

    await this.invalidarCache(usuario_id);
    registrarDato('movimiento_creado', usuario_id, nuevo);
    return MovimientoMensaje.MOVEMENT_OK;
  }

  async update(id: string, dto: EditarMovimientoDto, usuario_id: string) {
    await this.unidadDeTrabajo.ejecutar(async (tx) => {
      const actual = await tx.bloquearMovimiento(id, usuario_id);

      if (!actual || actual.borrado) {
        throw new NotFoundException(MovimientoErrorMensaje.MOVEMENT_NOT_FOUND);
      }

      const antes: DatosMovimiento = actual;
      const despues: DatosMovimiento = {
        tipo: dto.tipo ?? antes.tipo,
        estado: dto.estado ?? antes.estado,
        fecha: dto.fecha ?? antes.fecha,
        concepto: dto.concepto ?? antes.concepto,
        movimiento: dto.movimiento ?? antes.movimiento,
        categoriaId: dto.categoria_id ?? antes.categoriaId,
        cuentaId: dto.cuenta_id ?? antes.cuentaId,
        // null borra el dato; sin enviar, queda como estaba.
        contraparte:
          dto.contraparte !== undefined ? dto.contraparte : antes.contraparte,
        nota: dto.nota !== undefined ? dto.nota : antes.nota,
      };

      await this.validar(tx, despues, usuario_id, antes);
      await tx.actualizar(id, despues);
    });

    await this.invalidarCache(usuario_id);
    registrarDato('movimiento_actualizado', usuario_id, id);
    return MovimientoMensaje.MOVEMENT_UPDATED;
  }

  async remove(id: string, usuario_id: string) {
    await this.unidadDeTrabajo.ejecutar(async (tx) => {
      const actual = await tx.bloquearMovimiento(id, usuario_id);

      if (!actual || actual.borrado) {
        throw new NotFoundException(MovimientoErrorMensaje.MOVEMENT_NOT_FOUND);
      }

      await tx.borrar(id);
    });

    await this.invalidarCache(usuario_id);
    registrarDato('movimiento_borrado', usuario_id, id);
    return MovimientoMensaje.MOVEMENT_DELETED;
  }

  async recover(id: string, usuario_id: string) {
    await this.unidadDeTrabajo.ejecutar(async (tx) => {
      const actual = await tx.bloquearMovimiento(id, usuario_id);

      if (!actual) {
        throw new NotFoundException(MovimientoErrorMensaje.MOVEMENT_NOT_FOUND);
      }

      if (!actual.borrado) {
        throw new BadRequestException(
          MovimientoErrorMensaje.MOVEMENT_NOT_RESTORED,
        );
      }

      // Sin `antes`: la cuenta y la categoría tienen que seguir vigentes.
      await this.validar(tx, actual, usuario_id);
      await tx.restaurar(id);
    });

    await this.invalidarCache(usuario_id);
    registrarDato('movimiento_restaurado', usuario_id, id);
    return MovimientoMensaje.MOVEMENT_RESTORED;
  }

  /** El saldo de las cuentas depende de los movimientos. */
  private invalidarCache(usuario_id: string) {
    return this.cache.invalidar(usuario_id, 'movimientos', 'cuentas');
  }

  /**
   * La cuenta y la categoría deben ser del usuario. Las borradas solo valen si
   * el movimiento ya las usaba.
   */
  private async validar(
    tx: TransaccionMovimientos,
    datos: DatosMovimiento,
    usuarioId: string,
    antes?: DatosMovimiento,
  ) {
    const cuentaValida = await tx.existeCuenta(
      datos.cuentaId,
      usuarioId,
      datos.cuentaId === antes?.cuentaId,
    );

    if (!cuentaValida) throw new NotFoundException('Cuenta no encontrada');

    const tipo = await tx.tipoDeCategoria(
      datos.categoriaId,
      usuarioId,
      datos.categoriaId === antes?.categoriaId,
    );

    if (!tipo) throw new NotFoundException('Categoría no encontrada');

    if (tipo !== datos.tipo) {
      throw new BadRequestException(
        'El tipo de movimiento no se corresponde al tipo de la categoria',
      );
    }
  }
}
