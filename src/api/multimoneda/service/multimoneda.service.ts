import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PaginationService } from '@/core/services/pagination.service';
import { DefaultPageSize } from '@/shared/utils/constants/querying';
import { TransformDto } from '@/shared/utils';
import { registrarDato } from '@/shared/registro/eventos-datos';
import { hoyCordoba } from '@/api/recurrentes/domain/fechas';
import { BusquedaConsolidadoDto } from '../dto/busqueda-consolidado.dto';
import { BusquedaTipoCambioDto } from '../dto/busqueda-tipo-cambio.dto';
import { CreateTipoCambioDto } from '../dto/create-tipo-cambio.dto';
import { EditarTipoCambioDto } from '../dto/update-tipo-cambio.dto';
import { MonedaBasePropuestaDto } from '../dto/moneda-base-propuesta.dto';
import {
  ResponseConsolidadoDto,
  ResponseMonedaBasePropuestaDto,
  ResponseMovimientoConsolidadoDto,
  ResponseTipoCambioDto,
  ResponseTransferenciaCambioDto,
} from '../dto/response/response.multimoneda.dto';
import {
  diferenciaCambio,
  proponerMonedaBase,
  resolverConversion,
} from '../domain/conversion';
import {
  FilaMovimientoConsolidado,
  FilaTransferenciaCambio,
} from '../interfaces/consolidado.interface';
import { FilaTipoCambio } from '../interfaces/tipo-cambio.interface';
import {
  MultimonedaErrorMensaje,
  TipoCambioMensaje,
} from '../messages/multimoneda.message';
import { MultimonedaInterfaceRepository } from '../repository/multimoneda.interface.repository';

@Injectable()
export class MultimonedaService {
  private readonly logger = new Logger(MultimonedaService.name, {
    timestamp: true,
  });

  constructor(
    private readonly repositorio: MultimonedaInterfaceRepository,
    private readonly paginationService: PaginationService,
    @Inject(TransformDto)
    private readonly transform: TransformDto<object, object>,
  ) {}

  async guardarTipoCambio(dto: CreateTipoCambioDto, usuarioId: string) {
    await this.repositorio.guardarTipoCambio({
      usuarioId,
      monedaOrigen: dto.moneda_origen,
      monedaDestino: dto.moneda_destino,
      fecha: dto.fecha,
      valor: dto.valor,
    });
    registrarDato('tipo_cambio_guardado', usuarioId);
    return TipoCambioMensaje.GUARDADO;
  }

  async listarTiposCambio(usuarioId: string, param: BusquedaTipoCambioDto) {
    const page = param.page ?? 1;
    const take = param.limit ?? DefaultPageSize.TIPO_CAMBIO;
    const skip = this.paginationService.calculateOffset(take, page);
    const [filas, total] = await this.repositorio.listarTiposCambio(
      usuarioId,
      {
        monedaOrigen: param.moneda_origen,
        monedaDestino: param.moneda_destino,
      },
      skip,
      take,
    );
    registrarDato('tipo_cambio_listado', usuarioId);
    return {
      tiposCambio: filas.map((f) => this.aTipoCambio(f)),
      meta: {
        ...this.paginationService.createMetaTotal(take, page, total),
        total,
      },
    };
  }

  /** Corrige solo el valor; el par y la fecha no cambian. */
  async actualizarTipoCambio(
    id: string,
    dto: EditarTipoCambioDto,
    usuarioId: string,
  ) {
    await this.buscar(id, usuarioId);
    await this.repositorio.actualizarValor(id, dto.valor);
    registrarDato('tipo_cambio_actualizado', usuarioId, id);
    return TipoCambioMensaje.ACTUALIZADO;
  }

  /** Borrado físico: la tabla no guarda historial. Los movimientos ya convertidos no cambian. */
  async eliminarTipoCambio(id: string, usuarioId: string) {
    await this.buscar(id, usuarioId);
    await this.repositorio.eliminarTipoCambio(id);
    registrarDato('tipo_cambio_borrado', usuarioId, id);
    return TipoCambioMensaje.ELIMINADO;
  }

  /** Solo sugiere: la moneda base guardada no se toca sin confirmación del usuario. */
  monedaBasePropuesta(param: MonedaBasePropuestaDto) {
    const propuesta = proponerMonedaBase(param.pais);
    return this.convertir(propuesta, ResponseMonedaBasePropuestaDto);
  }

  /** Lee siempre de la base: un cambio de moneda base se ve al instante (AC-10.7). */
  async consolidado(usuarioId: string, param: BusquedaConsolidadoDto) {
    const mes = this.mesDe(param);
    const [monedaBase, totales] = await Promise.all([
      this.repositorio.monedaBaseDe(usuarioId),
      this.repositorio.totales(usuarioId, mes),
    ]);
    registrarDato('consolidado_consultado', usuarioId);
    const visible: ResponseConsolidadoDto = {
      monedaBase,
      ingresos: totales.ingresos,
      egresos: totales.egresos,
      saldo: Math.round((totales.ingresos - totales.egresos) * 100) / 100,
      pendientes: totales.pendientes,
    };
    return this.convertir(visible, ResponseConsolidadoDto);
  }

  async movimientosConsolidados(
    usuarioId: string,
    param: BusquedaConsolidadoDto,
  ) {
    const mes = this.mesDe(param);
    const [monedaBase, filas] = await Promise.all([
      this.repositorio.monedaBaseDe(usuarioId),
      this.repositorio.movimientos(usuarioId, mes),
    ]);
    registrarDato('consolidado_consultado', usuarioId);
    return {
      items: filas.map((f) => this.aMovimiento(f)),
      meta: { total: filas.length, monedaBase },
    };
  }

  async transferenciasConsolidadas(
    usuarioId: string,
    param: BusquedaConsolidadoDto,
  ) {
    const mes = this.mesDe(param);
    const [monedaBase, filas] = await Promise.all([
      this.repositorio.monedaBaseDe(usuarioId),
      this.repositorio.transferencias(usuarioId, mes),
    ]);
    registrarDato('consolidado_consultado', usuarioId);
    return {
      items: filas.map((f) => this.aTransferencia(f)),
      meta: { total: filas.length, monedaBase },
    };
  }

  private convertir<Z extends object>(origen: object, Clase: new () => Z): Z {
    return this.transform.transformDtoObject(origen, Clase) as Z;
  }

  private mesDe(param: BusquedaConsolidadoDto): string {
    return param.mes ?? `${hoyCordoba().slice(0, 7)}-01`;
  }

  private async buscar(id: string, usuarioId: string) {
    const fila = await this.repositorio.obtenerPorIdYUsuario(id, usuarioId);
    if (!fila) {
      this.logger.warn(`Tipo de cambio ${id} no encontrado para ${usuarioId}`);
      throw new NotFoundException(MultimonedaErrorMensaje.NO_ENCONTRADO);
    }
    return fila;
  }

  private aTipoCambio(f: FilaTipoCambio): ResponseTipoCambioDto {
    return this.convertir(f, ResponseTipoCambioDto);
  }

  /**
   * El TC guardado rige si se cotizó contra la base actual; si no, rige la
   * tabla (ya resuelta por la vista en tcAplicado). Sin ninguno: pendiente.
   */
  private aMovimiento(
    f: FilaMovimientoConsolidado,
  ): ResponseMovimientoConsolidadoDto {
    const guardado =
      f.tipoCambioGuardado !== null && f.monedaBaseTc !== null
        ? { valor: f.tipoCambioGuardado, monedaBaseTc: f.monedaBaseTc }
        : null;
    const aplicaGuardado = guardado?.monedaBaseTc === f.monedaBase;
    const conversion = resolverConversion({
      importe: f.importe,
      moneda: f.moneda,
      monedaBase: f.monedaBase,
      tipoCambioGuardado: guardado,
      tcTabla:
        !aplicaGuardado && f.tcAplicado !== null
          ? { valor: f.tcAplicado }
          : null,
    });
    const visible: ResponseMovimientoConsolidadoDto = {
      id: f.id,
      tipo: f.tipo,
      moneda: f.moneda,
      importeOriginal: f.importe,
      tipoCambioAplicado: conversion.tcAplicado,
      fechaTipoCambio: aplicaGuardado ? f.fechaTipoCambio : null,
      tipoCambioOrigen: aplicaGuardado ? f.tipoCambioOrigen : null,
      importeBase: conversion.importeBase,
      estadoConversion: conversion.estado,
    };
    return this.convertir(visible, ResponseMovimientoConsolidadoDto);
  }

  private aTransferencia(
    f: FilaTransferenciaCambio,
  ): ResponseTransferenciaCambioDto {
    const diferencia = diferenciaCambio(
      { importeBase: f.valorBaseOrigen },
      { importeBase: f.valorBaseDestino },
    );
    const mismaMoneda = f.monedaOrigen === f.monedaDestino;
    const visible: ResponseTransferenciaCambioDto = {
      transferenciaId: f.transferenciaId,
      monedaOrigen: f.monedaOrigen,
      importeOrigen: f.importeOrigen,
      monedaDestino: f.monedaDestino,
      importeDestino: f.importeDestino,
      valorBaseOrigen: f.valorBaseOrigen,
      valorBaseDestino: f.valorBaseDestino,
      diferenciaCambio: mismaMoneda ? null : diferencia,
      marca: f.marca,
      estadoConversion: mismaMoneda
        ? 'no_requiere'
        : diferencia === null
          ? 'pendiente'
          : 'convertido',
    };
    return this.convertir(visible, ResponseTransferenciaCambioDto);
  }
}
