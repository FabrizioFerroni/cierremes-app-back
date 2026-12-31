import { Injectable } from '@nestjs/common';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { ConciliacionResumenEntity } from '../entity/conciliacion-resumen.entity';
import {
  ConciliacionCreada,
  DatosConciliacion,
  ResumenParaConciliar,
} from '../interfaces/conciliacion.interface';
import { LineaSistema } from '../types/conciliacion.type';
import { ArchivoConciliacionRepositorio } from './archivo-conciliacion.repository';

@Injectable()
export abstract class ConciliacionInterfaceRepository
  extends BaseAbstractRepository<ConciliacionResumenEntity>
  implements ArchivoConciliacionRepositorio
{
  /** El resumen existe y es de esa tarjeta y de ese usuario. */
  abstract resumenParaConciliar(
    resumenId: string,
    tarjetaId: string,
    usuarioId: string,
  ): Promise<ResumenParaConciliar | null>;
  /** Id de la conciliación del resumen, si ya existe. */
  abstract conciliacionDeResumen(resumenId: string): Promise<string | null>;
  /** Consumos, cuotas y suscripciones en ARS del período, ordenados por fecha. */
  abstract lineasDelSistema(
    usuarioId: string,
    tarjetaId: string,
    periodo: string,
  ): Promise<LineaSistema[]>;
  /** Cabecera y diferencias en una transacción; un resumen se concilia una sola vez. */
  abstract crearConciliacion(
    datos: DatosConciliacion,
  ): Promise<ConciliacionCreada>;
  abstract listarArchivosVigentes(): ReturnType<
    ArchivoConciliacionRepositorio['listarArchivosVigentes']
  >;
  abstract marcarArchivoEliminado(id: string, eliminadoEn: Date): Promise<void>;
}
