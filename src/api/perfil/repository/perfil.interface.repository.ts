import { Injectable } from '@nestjs/common';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { UsuarioEntity } from '@/api/usuario/entity/usuario.entity';
import { CambiosPerfil, FilaPerfil } from '../interfaces/perfil.interface';

@Injectable()
export abstract class PerfilInterfaceRepository extends BaseAbstractRepository<UsuarioEntity> {
  abstract obtenerPerfil(usuarioId: string): Promise<FilaPerfil | null>;
  /** Devuelve false si el usuario ya no existe. */
  abstract actualizarPerfil(
    usuarioId: string,
    cambios: CambiosPerfil,
  ): Promise<boolean>;
  /** Borra la cuenta y todos sus datos, en una sola transacción. */
  abstract eliminarCuentaDefinitiva(usuarioId: string): Promise<boolean>;
}
