import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TipoCuenta } from '@/api/cuentas/utils/cuentas.enum';
import { registrarDato } from '@/shared/registro/eventos-datos';
import { CrearResumenTarjetaDto } from '../dto/resumen-tarjeta.dto';
import { TarjetaErrorMensaje } from '../messages/tarjetas.messages';
import { TarjetaInterfaceRepository } from '../repository/tarjeta.interface.repository';

/** Generación del resumen de un período de tarjeta (FR-15.3). */
@Injectable()
export class ResumenTarjetaService {
  constructor(
    @Inject(TarjetaInterfaceRepository)
    private readonly repository: TarjetaInterfaceRepository,
  ) {}

  async generar(
    usuarioId: string,
    tarjetaId: string,
    dto: CrearResumenTarjetaDto,
  ) {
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
    const resumen = await this.repository.generarResumen(
      usuarioId,
      tarjetaId,
      `${dto.periodo}-01`,
    );
    if (!resumen) {
      throw new BadRequestException(TarjetaErrorMensaje.CALENDAR_MISSING);
    }
    if (!resumen.creado) {
      throw new ConflictException(
        `${TarjetaErrorMensaje.STATEMENT_EXISTS}: ${resumen.id}`,
      );
    }
    registrarDato('resumen_tarjeta_creado', usuarioId, resumen.id);
    return { id: resumen.id };
  }

  async listar(usuarioId: string, tarjetaId: string) {
    await this.exigirTarjeta(tarjetaId, usuarioId);
    const resumenes = await this.repository.resumenesDeTarjeta(
      tarjetaId,
      usuarioId,
    );
    return { resumenes };
  }

  async obtener(usuarioId: string, tarjetaId: string, resumenId: string) {
    await this.exigirTarjeta(tarjetaId, usuarioId);
    const resumen = await this.repository.detalleResumen(
      resumenId,
      tarjetaId,
      usuarioId,
    );
    if (!resumen) {
      throw new NotFoundException(TarjetaErrorMensaje.STATEMENT_NOT_FOUND);
    }
    return { resumen };
  }

  private async exigirTarjeta(tarjetaId: string, usuarioId: string) {
    const tarjeta = await this.repository.tarjetaDelUsuario(
      tarjetaId,
      usuarioId,
    );
    if (!tarjeta) {
      throw new NotFoundException(TarjetaErrorMensaje.CARD_NOT_FOUND);
    }
  }
}
