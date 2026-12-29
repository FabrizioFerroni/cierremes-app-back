import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { CuentaErrorMensaje } from '@/api/cuentas/messages/cuenta.message';
import { CacheLecturaService } from '@/shared/cache/cache-lectura.service';
import { registrarDato } from '@/shared/registro/eventos-datos';
import { AjusteDto } from '../dto/ajuste.dto';
import { EditarAjusteDto } from '../dto/editar-ajuste.dto';
import { DatosAjuste } from '../interfaces/ajuste.interface';
import {
  AjusteErrorMensaje,
  AjusteMensaje,
} from '../messages/ajustes.messages';
import { AjusteInterfaceRepository } from '../repository/ajuste.interface.repository';

/** Ajustes de saldo (FR-16). El saldo lo recalcula la base desde la vista única. */
@Injectable()
export class AjusteService {
  constructor(
    @Inject(AjusteInterfaceRepository)
    private readonly ajusteRepository: AjusteInterfaceRepository,
    private readonly cache: CacheLecturaService,
  ) {}

  async create(usuarioId: string, dto: AjusteDto) {
    await this.exigirCuenta(dto.cuenta_id, usuarioId);
    const id = await this.ajusteRepository.crear(usuarioId, aDatos(dto));
    await this.invalidarCache(usuarioId);
    registrarDato('ajuste_creado', usuarioId, id);
    return AjusteMensaje.ADJUSTMENT_OK;
  }

  async listar(usuarioId: string, cuentaId: string) {
    await this.exigirCuenta(cuentaId, usuarioId);
    const ajustes = await this.ajusteRepository.listarPorCuenta(
      cuentaId,
      usuarioId,
    );
    return { ajustes };
  }

  async update(id: string, usuarioId: string, dto: EditarAjusteDto) {
    if (dto.cuenta_id) await this.exigirCuenta(dto.cuenta_id, usuarioId);
    const editado = await this.ajusteRepository.editar(
      id,
      usuarioId,
      aDatos(dto),
    );
    if (!editado) {
      throw new NotFoundException(AjusteErrorMensaje.ADJUSTMENT_NOT_FOUND);
    }
    await this.invalidarCache(usuarioId);
    registrarDato('ajuste_actualizado', usuarioId, id);
    return AjusteMensaje.ADJUSTMENT_UPDATED;
  }

  async remove(id: string, usuarioId: string) {
    if (!(await this.ajusteRepository.borrar(id, usuarioId))) {
      throw new NotFoundException(AjusteErrorMensaje.ADJUSTMENT_NOT_FOUND);
    }
    await this.invalidarCache(usuarioId);
    registrarDato('ajuste_borrado', usuarioId, id);
    return AjusteMensaje.ADJUSTMENT_DELETED;
  }

  private async exigirCuenta(cuentaId: string, usuarioId: string) {
    if (!(await this.ajusteRepository.cuentaDelUsuario(cuentaId, usuarioId))) {
      throw new NotFoundException(CuentaErrorMensaje.ACCOUNT_NOT_FOUND);
    }
  }

  private invalidarCache(usuarioId: string) {
    return this.cache.invalidar(usuarioId, 'cuentas', 'movimientos');
  }
}

/** Del contrato HTTP (snake_case) a los datos del repositorio. */
function aDatos(dto: EditarAjusteDto): DatosAjuste {
  return {
    cuentaId: dto.cuenta_id,
    importe: dto.importe,
    direccion: dto.direccion,
    fecha: dto.fecha,
    motivo: dto.motivo,
    nota: dto.nota,
  };
}
