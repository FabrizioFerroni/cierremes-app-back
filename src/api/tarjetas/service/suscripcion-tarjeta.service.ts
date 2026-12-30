import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TipoCuenta } from '@/api/cuentas/utils/cuentas.enum';
import { CacheLecturaService } from '@/shared/cache/cache-lectura.service';
import { registrarDato } from '@/shared/registro/eventos-datos';
import { SuscripcionTarjetaDto } from '../dto/suscripcion-tarjeta.dto';
import {
  TarjetaErrorMensaje,
  TarjetaMensaje,
} from '../messages/tarjetas.messages';
import { TarjetaInterfaceRepository } from '../repository/tarjeta.interface.repository';

/** Suscripciones mensuales con tarjeta de crédito (FR-15.2). */
@Injectable()
export class SuscripcionTarjetaService {
  constructor(
    @Inject(TarjetaInterfaceRepository)
    private readonly repository: TarjetaInterfaceRepository,
    private readonly cache: CacheLecturaService,
  ) {}

  async crear(
    usuarioId: string,
    tarjetaId: string,
    dto: SuscripcionTarjetaDto,
  ) {
    await this.exigirTarjeta(tarjetaId, usuarioId);
    if (
      !(await this.repository.categoriaDeEgreso(dto.categoria_id, usuarioId))
    ) {
      throw new BadRequestException(TarjetaErrorMensaje.CATEGORY_NOT_EXPENSE);
    }
    const id = await this.repository.crearSuscripcion(usuarioId, {
      tarjetaId,
      concepto: dto.concepto,
      categoriaId: dto.categoria_id,
      moneda: dto.moneda,
      importe: dto.importe,
      fechaInicio: dto.fecha_inicio,
    });
    await this.cache.invalidar(usuarioId, 'cuentas', 'movimientos');
    registrarDato('suscripcion_tarjeta_creada', usuarioId, id);
    return TarjetaMensaje.SUBSCRIPTION_OK;
  }

  async listar(usuarioId: string, tarjetaId: string) {
    await this.exigirTarjeta(tarjetaId, usuarioId);
    const suscripciones = await this.repository.listarSuscripciones(
      tarjetaId,
      usuarioId,
    );
    return { suscripciones };
  }

  async cargos(usuarioId: string, tarjetaId: string, suscripcionId: string) {
    await this.exigirTarjeta(tarjetaId, usuarioId);
    if (
      !(await this.repository.suscripcionExiste(
        suscripcionId,
        tarjetaId,
        usuarioId,
      ))
    ) {
      throw new NotFoundException(TarjetaErrorMensaje.SUBSCRIPTION_NOT_FOUND);
    }
    const cargos = await this.repository.listarCargos(suscripcionId, usuarioId);
    return { cargos };
  }

  private async exigirTarjeta(tarjetaId: string, usuarioId: string) {
    const tarjeta = await this.repository.tarjetaDelUsuario(
      tarjetaId,
      usuarioId,
    );
    if (!tarjeta) {
      throw new NotFoundException(TarjetaErrorMensaje.CARD_NOT_FOUND);
    }
    if (tarjeta.tipo !== TipoCuenta.TARJETA_CREDITO) {
      throw new BadRequestException(TarjetaErrorMensaje.NOT_CREDIT_CARD);
    }
  }
}
