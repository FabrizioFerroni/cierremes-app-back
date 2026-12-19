import { Tipos } from '@/shared/utils/enums/tipos.enum';
import { Injectable } from '@nestjs/common';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { UpdateResult } from 'typeorm';
import { UsuarioEntity } from '@/api/usuario/entity/usuario.entity';
import { CategoriaEntity } from '../entity/categoria.entyty';
import { EstadoListadoCategoria } from '../dto/busqueda.categoria';

export type ResultadoReasignacion =
  | 'no_encontrada'
  | 'destino_no_encontrado'
  | 'destino_invalido'
  | 'con_hijas'
  | number;

@Injectable()
export abstract class CategoriaInterfaceRepository extends BaseAbstractRepository<CategoriaEntity> {
  abstract guardar(data: CategoriaEntity): Promise<CategoriaEntity>;
  abstract obtenerTodos(
    usuario: UsuarioEntity,
    skip?: number,
    take?: number,
    q?: string,
    estado?: EstadoListadoCategoria,
  ): Promise<[CategoriaEntity[], number]>;
  abstract archivar(id: string, usuarioId: string): Promise<void>;
  abstract desarchivar(id: string): Promise<boolean>;
  abstract tieneHijas(id: string): Promise<boolean>;
  /** Devuelve cuántos movimientos pasó al destino, o por qué no pudo. */
  abstract reasignarYBorrar(
    id: string,
    destinoId: string,
    usuarioId: string,
  ): Promise<ResultadoReasignacion>;
  abstract obtenerPorId(id: string): Promise<CategoriaEntity>;
  abstract obtenerPorIdYUsuarioId(
    id: string,
    usuarioId: string,
  ): Promise<CategoriaEntity>;
  abstract obtenerPorIdRel(id: string): Promise<CategoriaEntity>;
  abstract borrar(id: string): Promise<UpdateResult>;
  abstract actualizar(id: string, data: CategoriaEntity): Promise<UpdateResult>;
  abstract obtenerRelaciones(): Promise<CategoriaEntity[]>;
  abstract categoriaYaExiste(
    nombre: string,
    id?: string,
    usuario?: UsuarioEntity,
    tipo?: Tipos,
  ): Promise<boolean>;
  abstract tieneMovimientos(id: string): Promise<boolean>;
  abstract existeRegistro(
    id: string,
    usuarioId: string,
    deleted?: boolean,
  ): Promise<boolean>;
  abstract restaurar(id: string): Promise<UpdateResult>;
}
