import { Injectable } from '@nestjs/common';
import { BaseAbstractRepository } from '@/config/database/repository/typeorm/base.repository';
import { AjusteEntity } from '../entity/ajuste.entity';
import { AjusteResponseDto } from '../dto/response/ajuste.response.dto';
import { DatosAjuste } from '../interfaces/ajuste.interface';

@Injectable()
export abstract class AjusteInterfaceRepository extends BaseAbstractRepository<AjusteEntity> {
  /** La cuenta existe, está viva y es del usuario. */
  abstract cuentaDelUsuario(
    cuentaId: string,
    usuarioId: string,
  ): Promise<boolean>;
  /** El ajuste existe, no está borrado y es del usuario. */
  abstract existeDelUsuario(id: string, usuarioId: string): Promise<boolean>;
  abstract crear(usuarioId: string, datos: DatosAjuste): Promise<string>;
  /** Solo cambia los campos presentes; devuelve false si no hay ajuste vivo. */
  abstract editar(
    id: string,
    usuarioId: string,
    cambios: Partial<DatosAjuste>,
  ): Promise<boolean>;
  /** Borrado lógico: la base recalcula el saldo de la cuenta. */
  abstract borrar(id: string, usuarioId: string): Promise<boolean>;
  /** Ajustes vigentes de la cuenta del usuario, del más reciente al más antiguo. */
  abstract listarPorCuenta(
    cuentaId: string,
    usuarioId: string,
  ): Promise<AjusteResponseDto[]>;
}
