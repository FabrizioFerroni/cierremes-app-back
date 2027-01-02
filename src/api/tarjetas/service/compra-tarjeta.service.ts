import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TipoCuenta } from '@/api/cuentas/utils/cuentas.enum';
import { CacheLecturaService } from '@/shared/cache/cache-lectura.service';
import { registrarDato } from '@/shared/registro/eventos-datos';
import { CompraTarjetaDto } from '../dto/compra-tarjeta.dto';
import {
  TarjetaErrorMensaje,
  TarjetaMensaje,
} from '../messages/tarjetas.messages';
import { TarjetaInterfaceRepository } from '../repository/tarjeta.interface.repository';

/** Compras con tarjeta de crédito en cuotas (FR-15): una compra, N cuotas. */
@Injectable()
export class CompraTarjetaService {
  constructor(
    @Inject(TarjetaInterfaceRepository)
    private readonly repository: TarjetaInterfaceRepository,
    private readonly cache: CacheLecturaService,
  ) {}

  async crear(usuarioId: string, tarjetaId: string, dto: CompraTarjetaDto) {
    if (dto.moneda === 'USD' && dto.cantidad_cuotas > 1) {
      throw new BadRequestException(TarjetaErrorMensaje.USD_SINGLE_PAYMENT);
    }
    await this.exigirTarjeta(tarjetaId, usuarioId);
    if (
      !(await this.repository.categoriaDeEgreso(dto.categoria_id, usuarioId))
    ) {
      throw new BadRequestException(TarjetaErrorMensaje.CATEGORY_NOT_EXPENSE);
    }
    const id = await this.repository.crearCompra(usuarioId, {
      tarjetaId,
      comercio: dto.comercio,
      fecha: dto.fecha,
      categoriaId: dto.categoria_id,
      moneda: dto.moneda,
      total: dto.total,
      cantidadCuotas: dto.cantidad_cuotas,
    });
    await this.invalidarCache(usuarioId);
    registrarDato('compra_tarjeta_creada', usuarioId, id);
    return TarjetaMensaje.PURCHASE_OK;
  }

  async listar(usuarioId: string, tarjetaId: string) {
    await this.exigirTarjeta(tarjetaId, usuarioId);
    const compras = await this.repository.listarCompras(tarjetaId, usuarioId);
    return { compras };
  }

  async anular(usuarioId: string, tarjetaId: string, compraId: string) {
    await this.exigirTarjeta(tarjetaId, usuarioId);
    const estado = await this.repository.estadoCompra(
      compraId,
      tarjetaId,
      usuarioId,
    );
    if (!estado) {
      throw new NotFoundException(TarjetaErrorMensaje.PURCHASE_NOT_FOUND);
    }
    if (estado.estado === 'anulada') {
      throw new ConflictException(
        TarjetaErrorMensaje.PURCHASE_ALREADY_CANCELED,
      );
    }
    if (estado.cuotasPagadas > 0) {
      // La nota queda persistida en la misma llamada; la respuesta es 409.
      await this.repository.anularCompraConNotaCredito(compraId, usuarioId);
      await this.invalidarCache(usuarioId);
      registrarDato('compra_tarjeta_anulada', usuarioId, compraId);
      throw new ConflictException(
        TarjetaErrorMensaje.PURCHASE_HAS_PAID_INSTALLMENTS,
      );
    }
    await this.repository.anularCompra(compraId, usuarioId);
    await this.invalidarCache(usuarioId);
    registrarDato('compra_tarjeta_anulada', usuarioId, compraId);
    return TarjetaMensaje.PURCHASE_CANCELED;
  }

  async cuotasPorTerminar(usuarioId: string) {
    const compras = await this.repository.cuotasPorTerminar(usuarioId);
    return { compras };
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

  private invalidarCache(usuarioId: string) {
    return this.cache.invalidar(usuarioId, 'cuentas', 'movimientos');
  }
}
