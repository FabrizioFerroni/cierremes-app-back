import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { armarCsv } from './csv-movimientos';
import {
  calcularResumen,
  limiteExclusivo,
  mesAnterior,
  periodoDelMes,
  variacionPorcentual,
} from './resumen-mensual';
import { MensualMovimientosDto } from '../dto/mensual.dto';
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
import { resolverTipoCambio, SIN_TIPO_CAMBIO } from './tipo-cambio-movimiento';

/** Mes actual (AAAA-MM) en la zona horaria de Córdoba. */
function mesActualCordoba(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Cordoba',
    year: 'numeric',
    month: '2-digit',
  })
    .format(new Date())
    .slice(0, 7);
}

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

  /** CSV de los movimientos del usuario, opcionalmente entre dos fechas. */
  async exportarCsv(usuario_id: string, desde?: string, hasta?: string) {
    if (desde && hasta && desde > hasta) {
      throw new BadRequestException(MovimientoErrorMensaje.RANGE_INVALID);
    }
    const movimientos = await this.movimientoRepository.exportarPorUsuario(
      usuario_id,
      desde,
      hasta,
    );
    return armarCsv(
      movimientos.map((m) => ({
        fecha: m.fecha,
        concepto: m.concepto,
        movimiento: m.movimiento,
        cuenta: m.cuenta?.nombre,
        categoria: m.categoria?.nombre,
        estado: m.estado,
        contraparte: m.contraparte,
      })),
    );
  }

  /** Neto del mes AAAA-MM: ingresos pagados menos egresos pagados (los pendientes no cuentan). */
  async totalDelMes(usuario_id: string, mes: string) {
    const [anio, numero] = mes.split('-').map(Number);
    const siguiente =
      numero === 12
        ? `${anio + 1}-01-01`
        : `${anio}-${String(numero + 1).padStart(2, '0')}-01`;
    const total = await this.movimientoRepository.totalPagado(
      usuario_id,
      `${mes}-01`,
      siguiente,
    );
    return { mes, total };
  }

  /** Vista mensual: período, resumen (respeta los filtros) y página del detalle. */
  async vistaMensual(usuario_id: string, param: MensualMovimientosDto) {
    const mes = param.mes ?? mesActualCordoba();
    const page = param.page ?? 1;
    const limit = param.limit ?? DefaultPageSize.MOVEMENT;
    const filtros = {
      concepto: param.concepto?.trim() || undefined,
      cuentaId: param.cuenta_id,
      categoriaId: param.categoria_id,
      tipo: param.tipo,
      estado: param.estado,
    };

    const diaInicio = await this.movimientoRepository.diaInicioMes(usuario_id);

    return await this.cache.leer(
      'movimientos',
      usuario_id,
      `mensual:${mes}:${diaInicio}:${page}:${limit}:${JSON.stringify(filtros)}`,
      async () => {
        const periodo = periodoDelMes(mes, diaInicio);
        const limiteSup = limiteExclusivo(mes, diaInicio);
        const [data, count] = await this.movimientoRepository.listarMensual(
          usuario_id,
          periodo.desde,
          limiteSup,
          filtros,
          this.paginationService.calculateOffset(limit, page),
          limit,
        );
        const actual = calcularResumen([
          ...(await this.movimientoRepository.agregadosMensual(
            usuario_id,
            periodo.desde,
            limiteSup,
            filtros,
          )),
          ...(await this.movimientoRepository.agregadosAjustes(
            usuario_id,
            periodo.desde,
            limiteSup,
            filtros,
          )),
        ]);
        const previo = calcularResumen(
          await this.movimientoRepository.agregadosMensual(
            usuario_id,
            periodoDelMes(mesAnterior(mes), diaInicio).desde,
            periodo.desde,
            filtros,
          ),
        );
        return {
          periodo,
          resumen: {
            ...actual,
            variacionPct: variacionPorcentual(actual.neto, previo.neto),
          },
          movimientos: this.transform.transformDtoArray(
            data,
            ResponseMovimientoDto,
          ),
          meta: this.paginationService.createMetaTotal(limit, page, count),
        };
      },
    );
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
    const {
      categoria_id,
      cuenta_id,
      transferencia_tipo,
      alias_cbu,
      moneda,
      tipo_cambio,
      usar_tipo_cambio_tabla,
      ...resto
    } = dto;
    const datos: DatosMovimiento = {
      ...resto,
      transferenciaTipo: transferencia_tipo,
      aliasCbu: alias_cbu,
      categoriaId: categoria_id,
      cuentaId: cuenta_id,
    };

    let nuevo: string;
    await this.unidadDeTrabajo.ejecutar(async (tx) => {
      await this.validar(tx, datos, usuario_id);
      // La base rechaza (CM020) una moneda distinta de la de la cuenta.
      datos.moneda = moneda ?? (await tx.monedaDeCuenta(cuenta_id, usuario_id));
      const bloque = await resolverTipoCambio(tx, usuario_id, {
        moneda: datos.moneda,
        fecha: datos.fecha,
        tipoCambio: tipo_cambio,
        usarTabla: usar_tipo_cambio_tabla,
      });
      nuevo = await tx.crear(usuario_id, { ...datos, ...bloque });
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
        aliasCbu: dto.alias_cbu !== undefined ? dto.alias_cbu : antes.aliasCbu,
        nota: dto.nota !== undefined ? dto.nota : antes.nota,
        transferenciaTipo:
          dto.transferencia_tipo !== undefined
            ? dto.transferencia_tipo
            : antes.transferenciaTipo,
      };

      await this.validar(tx, despues, usuario_id, antes);
      Object.assign(
        despues,
        await this.monedaYTipoCambio(tx, usuario_id, antes, despues, dto),
      );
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

  /**
   * La moneda sigue a la cuenta. El tipo de cambio guardado se conserva salvo
   * que se pida otro o cambie la moneda (entonces ya no corresponde).
   */
  private async monedaYTipoCambio(
    tx: TransaccionMovimientos,
    usuarioId: string,
    antes: DatosMovimiento,
    despues: DatosMovimiento,
    dto: EditarMovimientoDto,
  ): Promise<DatosMovimiento> {
    const moneda =
      (await tx.monedaDeCuenta(despues.cuentaId, usuarioId)) ?? antes.moneda;
    const bloque = await resolverTipoCambio(tx, usuarioId, {
      moneda,
      fecha: despues.fecha,
      tipoCambio: dto.tipo_cambio,
      usarTabla: dto.usar_tipo_cambio_tabla,
    });
    if (bloque) return { ...despues, moneda, ...bloque };
    if (moneda !== antes.moneda)
      return { ...despues, moneda, ...SIN_TIPO_CAMBIO };
    return {
      ...despues,
      moneda,
      tipoCambio: antes.tipoCambio,
      fechaTipoCambio: antes.fechaTipoCambio,
      monedaBaseTc: antes.monedaBaseTc,
      tipoCambioOrigen: antes.tipoCambioOrigen,
    };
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
