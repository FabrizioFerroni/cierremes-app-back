import { Injectable } from '@nestjs/common';
import { UsuarioEntity } from '../entity/usuario.entity';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { UpdateResult } from 'typeorm';

@Injectable()
export abstract class UsuarioInterfaceRepository extends BaseAbstractRepository<UsuarioEntity> {
  abstract guardar(data: UsuarioEntity): Promise<UsuarioEntity>;
  abstract obtenerTodos(
    deletedAt: boolean,
    skip?: number,
    take?: number,
  ): Promise<UsuarioEntity[]>;
  abstract obtenerPorId(id: string, deleted?: boolean): Promise<UsuarioEntity>;
  abstract obtenerPassword(id: string): Promise<string>;
  abstract borrar(id: string): Promise<UpdateResult>;
  abstract actualizar(id: string, data: UsuarioEntity): Promise<UpdateResult>;
  abstract obtenerRelaciones(): Promise<UsuarioEntity[]>;
  abstract usuarioYaExiste(email: string, id?: string): Promise<boolean>;
  abstract existeReg(id: string, deleted?: boolean): Promise<boolean>;
  /**
   * Suma un intento fallido de login en una sola sentencia (sin perder
   * conteos en paralelo) y devuelve el total. Un bloqueo vencido reinicia la
   * cuenta en 1.
   */
  abstract incrementarIntentos(id: string): Promise<number>;
  abstract restaurar(id: string): Promise<UpdateResult>;
}
