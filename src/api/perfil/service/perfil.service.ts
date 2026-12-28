import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { TransformDto } from '@/shared/utils';
import { CacheLecturaService } from '@/shared/cache/cache-lectura.service';
import { registrarDato } from '@/shared/registro/eventos-datos';
import { EditarPerfilDto } from '../dto/editar-perfil.dto';
import { ResponsePerfilDto } from '../dto/response/response.perfil.dto';
import { CambiosPerfil, FilaPerfil } from '../interfaces/perfil.interface';
import { PerfilErrorMensaje, PerfilMensaje } from '../messages/perfil.message';
import { PerfilInterfaceRepository } from '../repository/perfil.interface.repository';

@Injectable()
export class PerfilService {
  constructor(
    private readonly repositorio: PerfilInterfaceRepository,
    private readonly cache: CacheLecturaService,
    @Inject(TransformDto)
    private readonly transform: TransformDto<FilaPerfil, ResponsePerfilDto>,
  ) {}

  async obtener(usuarioId: string) {
    const perfil = await this.repositorio.obtenerPerfil(usuarioId);
    if (!perfil) throw new NotFoundException(PerfilErrorMensaje.NO_ENCONTRADO);
    return this.transform.transformDtoObject(perfil, ResponsePerfilDto);
  }

  async actualizar(usuarioId: string, dto: EditarPerfilDto) {
    const cambios: CambiosPerfil = {
      nombre: dto.nombre,
      apellido: dto.apellido,
      pais: dto.pais,
      monedaBase: dto.moneda_base,
      zonaHoraria: dto.zona_horaria,
      formatoFecha: dto.formato_fecha,
      diaInicioMes: dto.dia_inicio_mes,
    };
    const existe = await this.repositorio.actualizarPerfil(usuarioId, cambios);
    if (!existe) throw new NotFoundException(PerfilErrorMensaje.NO_ENCONTRADO);
    registrarDato('perfil_actualizado', usuarioId);
    return PerfilMensaje.ACTUALIZADO;
  }

  async eliminar(usuarioId: string) {
    const existia = await this.repositorio.eliminarCuentaDefinitiva(usuarioId);
    if (!existia) throw new NotFoundException(PerfilErrorMensaje.NO_ENCONTRADO);
    await this.cache.invalidar(
      usuarioId,
      'cuentas',
      'movimientos',
      'categorias',
    );
    registrarDato('perfil_borrado', usuarioId);
    return PerfilMensaje.ELIMINADO;
  }
}
