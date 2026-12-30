import { Injectable } from '@nestjs/common';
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
  /** Anula la compra y borra sus cuotas pendientes con sus movimientos. */
  abstract anularCompra(compraId: string, usuarioId: string): Promise<void>;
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
  abstract cuotasPorTerminar(
    usuarioId: string,
  ): Promise<CuotasPorTerminarResponseDto[]>;
}
