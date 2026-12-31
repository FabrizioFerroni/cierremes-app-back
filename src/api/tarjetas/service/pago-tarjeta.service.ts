import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TipoCuenta } from '@/api/cuentas/utils/cuentas.enum';
import { hoyCordoba } from '@/api/recurrentes/domain/fechas';
import { CacheLecturaService } from '@/shared/cache/cache-lectura.service';
import { registrarDato } from '@/shared/registro/eventos-datos';
import { PagoTarjetaDto } from '../dto/pago-tarjeta.dto';
import { DatosPago } from '../interfaces/tarjeta.interface';
import {
  TarjetaErrorMensaje,
  TarjetaMensaje,
} from '../messages/tarjetas.messages';
import { TarjetaInterfaceRepository } from '../repository/tarjeta.interface.repository';

/** Pago total o parcial de un resumen de tarjeta (FR-15.3). */
@Injectable()
export class PagoTarjetaService {
  constructor(
    @Inject(TarjetaInterfaceRepository)
    private readonly repository: TarjetaInterfaceRepository,
    private readonly cache: CacheLecturaService,
  ) {}

  async pagar(
    usuarioId: string,
    tarjetaId: string,
    resumenId: string,
    dto: PagoTarjetaDto,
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
    const resumen = await this.repository.resumenDelUsuario(
      resumenId,
      tarjetaId,
      usuarioId,
    );
    if (!resumen) {
      throw new NotFoundException(TarjetaErrorMensaje.STATEMENT_NOT_FOUND);
    }
    if (resumen.estado === 'pagado') {
      throw new ConflictException(TarjetaErrorMensaje.STATEMENT_ALREADY_PAID);
    }
    if (dto.fecha > hoyCordoba()) {
      throw new BadRequestException(TarjetaErrorMensaje.PAYMENT_DATE_FUTURE);
    }
    if (dto.fecha < resumen.fechaCierre) {
      throw new BadRequestException(
        TarjetaErrorMensaje.PAYMENT_DATE_BEFORE_CLOSING,
      );
    }
    const origen = await this.repository.cuentaDeOrigen(
      dto.cuenta_origen_id,
      usuarioId,
    );
    if (!origen) {
      throw new NotFoundException(TarjetaErrorMensaje.ORIGIN_ACCOUNT_NOT_FOUND);
    }
    if (
      dto.cuenta_origen_id === tarjetaId ||
      origen.tipo === TipoCuenta.TARJETA_CREDITO
    ) {
      throw new BadRequestException(TarjetaErrorMensaje.ORIGIN_IS_CARD);
    }

    const datos = this.armarPago(
      tarjetaId,
      resumenId,
      origen.moneda,
      resumen.pendienteUsd,
      dto,
    );
    const id = await this.repository.registrarPago(usuarioId, datos);
    await this.cache.invalidar(usuarioId, 'cuentas', 'movimientos');
    registrarDato('pago_tarjeta_creado', usuarioId, id);
    return TarjetaMensaje.PAYMENT_OK;
  }

  /**
   * Misma moneda: sin conversión. ARS pagando USD: pesos = importe × cambio;
   * cancela deuda USD si la hay y, si no, deuda ARS por esos pesos.
   */
  private armarPago(
    tarjetaId: string,
    resumenId: string,
    monedaOrigen: string,
    pendienteUsd: number,
    dto: PagoTarjetaDto,
  ): DatosPago {
    const base = {
      tarjetaId,
      resumenId,
      cuentaOrigenId: dto.cuenta_origen_id,
      monedaAplicada: dto.moneda,
      importeAplicado: dto.importe,
      fecha: dto.fecha,
    };
    if (monedaOrigen === dto.moneda) {
      if (dto.tipo_cambio !== undefined) {
        throw new BadRequestException(
          TarjetaErrorMensaje.PAYMENT_EXCHANGE_RATE_NOT_ALLOWED,
        );
      }
      return {
        ...base,
        monedaOrigen,
        importePagado: dto.importe,
        tipoCambio: 1,
      };
    }
    if (monedaOrigen === 'ARS' && dto.moneda === 'USD') {
      if (dto.tipo_cambio === undefined) {
        throw new BadRequestException(
          TarjetaErrorMensaje.PAYMENT_NEEDS_EXCHANGE_RATE,
        );
      }
      const pesos = Math.round(dto.importe * dto.tipo_cambio * 100) / 100;
      // Sin deuda USD pendiente, el pago en USD cancela la deuda en ARS por
      // su equivalente en pesos al tipo de cambio indicado.
      if (pendienteUsd <= 0) {
        return {
          ...base,
          monedaAplicada: 'ARS',
          importeAplicado: pesos,
          monedaOrigen,
          importePagado: pesos,
          tipoCambio: dto.tipo_cambio,
        };
      }
      return {
        ...base,
        monedaOrigen,
        importePagado: pesos,
        tipoCambio: dto.tipo_cambio,
      };
    }
    throw new BadRequestException(
      TarjetaErrorMensaje.PAYMENT_CURRENCY_UNSUPPORTED,
    );
  }
}
