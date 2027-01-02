import { Injectable } from '@nestjs/common';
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

@Injectable()
export abstract class TarjetaInterfaceRepository extends BaseAbstractRepository<CompraTarjetaEntity> {
  /** La cuenta existe, está viva y es del usuario; devuelve su tipo. */
  abstract tarjetaDelUsuario(
    tarjetaId: string,
    usuarioId: string,
  ): Promise<TarjetaDelUsuario | null>;
  /** La categoría es de egreso, vigente y del usuario. */
  abstract categoriaDeEgreso(
    categoriaId: string,
    usuarioId: string,
  ): Promise<boolean>;
  /**
   * Compra, cuotas y un movimiento de egreso por cuota, en una transacción.
   * El período de la primera cuota y el vencimiento salen del calendario.
   */
  abstract crearCompra(usuarioId: string, datos: DatosCompra): Promise<string>;
  abstract listarCompras(
    tarjetaId: string,
    usuarioId: string,
  ): Promise<CompraResponseDto[]>;
  abstract estadoCompra(
    compraId: string,
    tarjetaId: string,
    usuarioId: string,
  ): Promise<EstadoCompra | null>;
  /** Anula la compra y sus cuotas pendientes (lógico, sin DELETE). */
  abstract anularCompra(compraId: string, usuarioId: string): Promise<void>;
  /**
   * En una transacción: anula la compra y sus cuotas pendientes, e inserta el
   * Ingreso y la nota de crédito por la suma de las cuotas pagadas.
   */
  abstract anularCompraConNotaCredito(
    compraId: string,
    usuarioId: string,
  ): Promise<void>;
  abstract listarCalendario(
    tarjetaId: string,
    usuarioId: string,
  ): Promise<CalendarioResponseDto[]>;
  /** Crea o reemplaza solo el mes indicado. */
  abstract guardarCalendario(
    tarjetaId: string,
    usuarioId: string,
    datos: DatosCalendario,
  ): Promise<void>;
  /**
   * Suscripción y su primer cargo (con su movimiento de egreso al
   * vencimiento del período), en una transacción.
   */
  abstract crearSuscripcion(
    usuarioId: string,
    datos: DatosSuscripcion,
  ): Promise<string>;
  abstract listarSuscripciones(
    tarjetaId: string,
    usuarioId: string,
  ): Promise<SuscripcionResponseDto[]>;
  abstract suscripcionExiste(
    suscripcionId: string,
    tarjetaId: string,
    usuarioId: string,
  ): Promise<boolean>;
  abstract listarCargos(
    suscripcionId: string,
    usuarioId: string,
  ): Promise<CargoSuscripcionResponseDto[]>;
  abstract resumenDelUsuario(
    resumenId: string,
    tarjetaId: string,
    usuarioId: string,
  ): Promise<ResumenDelUsuario | null>;
  /** Cuenta viva del usuario; devuelve su tipo y moneda. */
  abstract cuentaDeOrigen(
    cuentaId: string,
    usuarioId: string,
  ): Promise<CuentaDeOrigen | null>;
  /**
   * Dos movimientos 'pago_tarjeta' (cuenta origen y tarjeta), el registro del
   * pago y los totales y estado del resumen, en una transacción.
   */
  abstract registrarPago(usuarioId: string, datos: DatosPago): Promise<string>;
  /**
   * Crea el resumen del período con cierre y vencimiento del calendario y
   * saldos calculados; null si el período no tiene calendario. Si ya existe
   * devuelve el existente sin duplicar.
   */
  abstract generarResumen(
    usuarioId: string,
    tarjetaId: string,
    periodo: string,
  ): Promise<ResumenGenerado | null>;
  /** Resúmenes de la tarjeta, del período más reciente al más antiguo. */
  abstract resumenesDeTarjeta(
    tarjetaId: string,
    usuarioId: string,
  ): Promise<ResumenResponseDto[]>;
  abstract detalleResumen(
    resumenId: string,
    tarjetaId: string,
    usuarioId: string,
  ): Promise<ResumenResponseDto | null>;
  abstract cuotasPorTerminar(
    usuarioId: string,
  ): Promise<CuotasPorTerminarResponseDto[]>;
}
