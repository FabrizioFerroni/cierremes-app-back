import { Injectable } from '@nestjs/common';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { UpdateResult } from 'typeorm';
import { CuentaEntity } from '../entity/cuenta.entity';
import { EstadoListadoCuenta } from '../utils/cuentas.enum';
import { UsuarioEntity } from '@/api/usuario/entity/usuario.entity';

export interface ResultadoBorradoDefinitivo {
  estado: 'no_encontrada' | 'activa' | 'borrada';
  /** Solo cuando `estado` es `borrada`. */
  movimientos?: number;
}

@Injectable()
export abstract class CuentaInterfaceRepository extends BaseAbstractRepository<CuentaEntity> {
  abstract guardar(data: CuentaEntity): Promise<CuentaEntity>;
  abstract obtenerTodos(skip?: number, take?: number): Promise<CuentaEntity[]>;
  abstract obtenerTodosAndCount(
    skip?: number,
    take?: number,
  ): Promise<[CuentaEntity[], number]>;
  abstract obtenerTodosPorUsuario(
    usuario: UsuarioEntity,
    skip?: number,
    take?: number,
    q?: string,
    estado?: EstadoListadoCuenta,
  ): Promise<[CuentaEntity[], number]>;
  abstract obtenerPorId(id: string): Promise<CuentaEntity>;
  abstract obtenerPorIdYUsuarioId(
    id: string,
    usuario: UsuarioEntity,
  ): Promise<CuentaEntity>;
  abstract obtenerPorIdRel(id: string): Promise<CuentaEntity>;
  abstract borrar(id: string): Promise<UpdateResult>;
  abstract actualizar(id: string, data: CuentaEntity): Promise<UpdateResult>;
  abstract obtenerRelaciones(): Promise<CuentaEntity[]>;
  abstract cuentaYaExiste(
    nombre: string,
    id?: string,
    usuario?: UsuarioEntity,
  ): Promise<boolean>;
  abstract nroCuentaYaExiste(
    nroCuenta: string,
    id?: string,
    usuario?: UsuarioEntity,
  ): Promise<boolean>;
  abstract existeRegistro(
    id: string,
    usuarioId: string,
    deleted?: boolean,
  ): Promise<boolean>;
  /** Cuenta todos los movimientos de la cuenta, también los borrados (se pueden restaurar). */
  abstract tieneMovimientos(id: string): Promise<boolean>;
  abstract archivar(id: string, archivar: boolean): Promise<UpdateResult>;
  /** Borra físicamente una cuenta archivada y sus movimientos, todo o nada. */
  abstract borrarDefinitivo(
    id: string,
    usuarioId: string,
  ): Promise<ResultadoBorradoDefinitivo>;
  abstract restaurar(id: string): Promise<UpdateResult>;
}
