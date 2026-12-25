import { Injectable } from '@nestjs/common';
import { UpdateResult } from 'typeorm';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { RecurrenteEntity } from '../entity/recurrente.entity';

export type DatosRecurrente = Omit<
  RecurrenteEntity,
  'id' | 'createdAt' | 'updatedAt' | 'deletedAt'
>;

/** Filtros del listado: hoy ninguno; se agregan acá (estado, frecuencia, tipo, texto). */
export type FiltrosRecurrentes = Record<string, never>;

/** Operaciones de una misma transacción de generación (todo o nada). */
export interface ContextoGeneracion {
  /** Último día procesado ('YYYY-MM-DD') o null si nunca corrió. `bloquear` toma el candado de la fila. */
  ultimoProceso(bloquear: boolean): Promise<string | null>;
  /** Plantillas activas con cuenta y categoría vigentes, que se solapan con el rango. */
  plantillasActivas(
    desde: string,
    hasta: string,
    usuarioId?: string,
  ): Promise<RecurrenteEntity[]>;
  /** Inserta las ocurrencias como movimientos pendientes; devuelve cuántas son nuevas. */
  insertarOcurrencias(
    plantilla: RecurrenteEntity,
    fechas: string[],
  ): Promise<number>;
  avanzarUltimoProceso(hoy: string): Promise<void>;
}

@Injectable()
export abstract class RecurrenteInterfaceRepository extends BaseAbstractRepository<RecurrenteEntity> {
  abstract guardar(data: DatosRecurrente): Promise<RecurrenteEntity>;
  abstract listarPorUsuario(
    usuarioId: string,
    skip: number,
    take: number,
    filtros?: FiltrosRecurrentes,
  ): Promise<[RecurrenteEntity[], number]>;
  abstract obtenerPorIdYUsuario(
    id: string,
    usuarioId: string,
  ): Promise<RecurrenteEntity | null>;
  abstract actualizar(
    id: string,
    cambios: Partial<DatosRecurrente>,
  ): Promise<UpdateResult>;
  abstract borrar(id: string): Promise<UpdateResult>;
  abstract cuentaActivaDelUsuario(
    cuentaId: string,
    usuarioId: string,
  ): Promise<boolean>;
  /** Categoría del usuario, del tipo dado, activa y que no es de sistema. */
  abstract categoriaActivaDelUsuario(
    categoriaId: string,
    usuarioId: string,
    tipo: string,
  ): Promise<boolean>;
  abstract enTransaccion<T>(
    trabajo: (contexto: ContextoGeneracion) => Promise<T>,
  ): Promise<T>;
}
