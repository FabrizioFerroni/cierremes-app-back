import { Injectable } from '@nestjs/common';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { TipoCambioEntity } from '../entity/tipo-cambio.entity';
import {
  FilaMovimientoConsolidado,
  FilaTransferenciaCambio,
  TotalesConsolidado,
} from '../interfaces/consolidado.interface';
import {
  DatosTipoCambio,
  FilaTipoCambio,
  FiltroTipoCambio,
} from '../interfaces/tipo-cambio.interface';

@Injectable()
export abstract class MultimonedaInterfaceRepository extends BaseAbstractRepository<TipoCambioEntity> {
  /** Un valor por usuario, par y fecha: si ya existe lo corrige. */
  abstract guardarTipoCambio(data: DatosTipoCambio): Promise<void>;
  abstract listarTiposCambio(
    usuarioId: string,
    filtro: FiltroTipoCambio,
    skip: number,
    take: number,
  ): Promise<[FilaTipoCambio[], number]>;
  abstract obtenerPorIdYUsuario(
    id: string,
    usuarioId: string,
  ): Promise<TipoCambioEntity | null>;
  abstract actualizarValor(id: string, valor: number): Promise<void>;
  abstract eliminarTipoCambio(id: string): Promise<void>;
  abstract monedaBaseDe(usuarioId: string): Promise<string>;
  abstract totales(usuarioId: string, mes: string): Promise<TotalesConsolidado>;
  abstract movimientos(
    usuarioId: string,
    mes: string,
  ): Promise<FilaMovimientoConsolidado[]>;
  abstract transferencias(
    usuarioId: string,
    mes: string,
  ): Promise<FilaTransferenciaCambio[]>;
}
