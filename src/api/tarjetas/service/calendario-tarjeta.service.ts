import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TipoCuenta } from '@/api/cuentas/utils/cuentas.enum';
import { CacheLecturaService } from '@/shared/cache/cache-lectura.service';
import { registrarDato } from '@/shared/registro/eventos-datos';
import { CalendarioTarjetaDto } from '../dto/calendario-tarjeta.dto';
import {
  TarjetaErrorMensaje,
  TarjetaMensaje,
} from '../messages/tarjetas.messages';
import { TarjetaInterfaceRepository } from '../repository/tarjeta.interface.repository';

/** Calendario mensual de cierre y vencimiento de una tarjeta (FR-15). */
@Injectable()
export class CalendarioTarjetaService {
  constructor(
    @Inject(TarjetaInterfaceRepository)
    private readonly repository: TarjetaInterfaceRepository,
    private readonly cache: CacheLecturaService,
  ) {}

  async listar(usuarioId: string, tarjetaId: string) {
    await this.exigirTarjeta(tarjetaId, usuarioId);
    const calendario = await this.repository.listarCalendario(
      tarjetaId,
      usuarioId,
    );
    return { calendario };
  }

  /** Solo toca el mes indicado: las compras ya cargadas no se reasignan. */
  async guardar(
    usuarioId: string,
    tarjetaId: string,
    periodo: string,
    dto: CalendarioTarjetaDto,
  ) {
    await this.exigirTarjeta(tarjetaId, usuarioId);
    if (dto.fecha_cierre.slice(0, 7) !== periodo.slice(0, 7)) {
      throw new BadRequestException(TarjetaErrorMensaje.CLOSING_OUT_OF_PERIOD);
    }
    if (dto.fecha_vencimiento <= dto.fecha_cierre) {
      throw new BadRequestException(TarjetaErrorMensaje.DUE_BEFORE_CLOSING);
    }
    await this.repository.guardarCalendario(tarjetaId, usuarioId, {
      periodo,
      fechaCierre: dto.fecha_cierre,
      fechaVencimiento: dto.fecha_vencimiento,
    });
    await this.cache.invalidar(usuarioId, 'cuentas', 'movimientos');
    registrarDato('calendario_tarjeta_guardado', usuarioId, tarjetaId);
    return TarjetaMensaje.CALENDAR_SAVED;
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
