import { Injectable } from '@nestjs/common';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { UsuarioEntity } from '@/api/usuario/entity/usuario.entity';
import {
  CambiosPerfil,
  DatosConfiguracionInicial,
  FilaPerfil,
} from '../interfaces/perfil.interface';

@Injectable()
export abstract class PerfilInterfaceRepository extends BaseAbstractRepository<UsuarioEntity> {
  abstract obtenerPerfil(usuarioId: string): Promise<FilaPerfil | null>;
  /** Devuelve false si el usuario ya no existe. */
  abstract actualizarPerfil(
    usuarioId: string,
    cambios: CambiosPerfil,
  ): Promise<boolean>;
  /** true si falta la configuración inicial; null si el usuario no existe. */
  abstract configuracionInicialPendiente(
    usuarioId: string,
  ): Promise<boolean | null>;
  /** Marca la configuración inicial como hecha. false si ya estaba hecha. */
  abstract reclamarConfiguracionInicial(
    usuarioId: string,
    datos: DatosConfiguracionInicial,
  ): Promise<boolean>;
  /** Deshace la marca si no se pudo crear la primera cuenta. */
  abstract liberarConfiguracionInicial(usuarioId: string): Promise<void>;
  /** Borra la cuenta y todos sus datos, en una sola transacción. */
  abstract eliminarCuentaDefinitiva(usuarioId: string): Promise<boolean>;
}
