import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { TransformDto } from '@/shared/utils';
import { CacheLecturaService } from '@/shared/cache/cache-lectura.service';
import { CuentaService } from '@/api/cuentas/service/cuenta.service';
import { AgregarCuentaDto } from '@/api/cuentas/dto/create.cuenta.dto';
import { registrarDato } from '@/shared/registro/eventos-datos';
import { EditarPerfilDto } from '../dto/editar-perfil.dto';
import { ConfiguracionInicialDto } from '../dto/configuracion-inicial.dto';
import { ResponseConfiguracionInicialDto } from '../dto/response/response.configuracion-inicial.dto';
import { ResponsePerfilDto } from '../dto/response/response.perfil.dto';
import { CambiosPerfil, FilaPerfil } from '../interfaces/perfil.interface';
import { PerfilErrorMensaje, PerfilMensaje } from '../messages/perfil.message';
import { PerfilInterfaceRepository } from '../repository/perfil.interface.repository';

@Injectable()
export class PerfilService {
  constructor(
    private readonly repositorio: PerfilInterfaceRepository,
    private readonly cache: CacheLecturaService,
    private readonly cuentas: CuentaService,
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

  async configuracionInicial(usuarioId: string) {
    const pendiente =
      await this.repositorio.configuracionInicialPendiente(usuarioId);
    if (pendiente === null) {
      throw new NotFoundException(PerfilErrorMensaje.NO_ENCONTRADO);
    }
    return plainToInstance(
      ResponseConfiguracionInicialDto,
      { pendiente },
      { excludeExtraneousValues: true },
    );
  }

  async guardarConfiguracionInicial(
    usuarioId: string,
    dto: ConfiguracionInicialDto,
  ) {
    const pendiente =
      await this.repositorio.configuracionInicialPendiente(usuarioId);
    if (pendiente === null) {
      throw new NotFoundException(PerfilErrorMensaje.NO_ENCONTRADO);
    }

    // Se reserva primero: dos pedidos a la vez no crean dos primeras cuentas.
    const reclamada = await this.repositorio.reclamarConfiguracionInicial(
      usuarioId,
      {
        monedaBase: dto.moneda_base,
        zonaHoraria: dto.zona_horaria,
        formatoFecha: dto.formato_fecha,
        diaInicioMes: dto.dia_inicio_mes,
      },
    );
    if (!reclamada) {
      throw new ConflictException(PerfilErrorMensaje.CONFIGURACION_YA_HECHA);
    }

    const cuenta: AgregarCuentaDto = {
      nombre: dto.cuenta.nombre,
      descripcion: null,
      saldo: dto.cuenta.saldo,
      icono: null,
      moneda: dto.cuenta.moneda,
      tipo: dto.cuenta.tipo,
      nro_cuenta: null,
      usuario_id: usuarioId,
    };
    try {
      await this.cuentas.create(cuenta);
    } catch (error) {
      await this.repositorio.liberarConfiguracionInicial(usuarioId);
      throw error;
    }

    registrarDato('perfil_actualizado', usuarioId);
    return PerfilMensaje.CONFIGURACION_INICIAL;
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
