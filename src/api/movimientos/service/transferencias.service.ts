import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { AgregarTransferenciaDto } from '../dto/transferencia.dto';
import { UnidadDeTrabajoMovimientos } from '../repository/movimientos.unit-of-work';
import { CacheLecturaService } from '@/shared/cache/cache-lectura.service';
import { registrarDato } from '@/shared/registro/eventos-datos';
import { Tipos } from '@/shared/utils/enums/tipos.enum';
import {
  MovimientoErrorMensaje,
  TransferenciaMensaje,
} from '../messages/movimientos.messages';
import { resolverTipoCambio } from './tipo-cambio-movimiento';

export const CLAVE_TRANSFERENCIA_INTERNA = 'transferencia_interna';

const CONCEPTO = 'Transferencia';

@Injectable()
export class TransferenciasService {
  private readonly logger = new Logger(TransferenciasService.name, {
    timestamp: true,
  });

  constructor(
    private readonly unidadDeTrabajo: UnidadDeTrabajoMovimientos,
    private readonly cache: CacheLecturaService,
  ) {}

  /**
   * Crea las dos patas (egreso en el origen, ingreso en el destino) en una
   * sola transacción. La base valida el par al confirmar.
   */
  async crear(dto: AgregarTransferenciaDto, usuarioId: string) {
    if (dto.cuenta_origen_id === dto.cuenta_destino_id) {
      throw new BadRequestException(
        'La cuenta de origen y la de destino deben ser distintas: no se puede transferir a la misma cuenta',
      );
    }

    const transferenciaId = randomUUID();
    await this.unidadDeTrabajo.ejecutar(async (tx) => {
      const monedaOrigen = await tx.monedaDeCuenta(
        dto.cuenta_origen_id,
        usuarioId,
      );
      if (!monedaOrigen) {
        throw new NotFoundException('Cuenta de origen no encontrada');
      }
      const monedaDestino = await tx.monedaDeCuenta(
        dto.cuenta_destino_id,
        usuarioId,
      );
      if (!monedaDestino) {
        throw new NotFoundException('Cuenta de destino no encontrada');
      }
      // Entre monedas distintas el importe que entra lo informa el usuario.
      if (monedaOrigen !== monedaDestino && dto.importe_destino === undefined) {
        throw new BadRequestException(
          MovimientoErrorMensaje.TRANSFERENCIA_SIN_IMPORTE_DESTINO,
        );
      }
      const importeDestino = dto.importe_destino ?? dto.importe;
      const tcOrigen = await resolverTipoCambio(tx, usuarioId, {
        moneda: monedaOrigen,
        fecha: dto.fecha,
        tipoCambio: dto.tipo_cambio_origen,
      });
      const tcDestino = await resolverTipoCambio(tx, usuarioId, {
        moneda: monedaDestino,
        fecha: dto.fecha,
        tipoCambio: dto.tipo_cambio_destino,
      });

      const comun = {
        estado: dto.estado,
        fecha: dto.fecha,
        concepto: CONCEPTO,
        nota: dto.nota ?? null,
        transferenciaTipo: 'interna' as const,
        transferenciaId,
      };
      await tx.crear(usuarioId, {
        ...comun,
        ...tcOrigen,
        tipo: Tipos.EGRESO,
        movimiento: dto.importe,
        moneda: monedaOrigen,
        cuentaId: dto.cuenta_origen_id,
        categoriaId: await tx.categoriaSistema(
          usuarioId,
          CLAVE_TRANSFERENCIA_INTERNA,
          Tipos.EGRESO,
        ),
      });
      await tx.crear(usuarioId, {
        ...comun,
        ...tcDestino,
        tipo: Tipos.INGRESO,
        movimiento: importeDestino,
        moneda: monedaDestino,
        cuentaId: dto.cuenta_destino_id,
        categoriaId: await tx.categoriaSistema(
          usuarioId,
          CLAVE_TRANSFERENCIA_INTERNA,
          Tipos.INGRESO,
        ),
      });
    });

    await this.invalidarCache(usuarioId);
    registrarDato('transferencia_creada', usuarioId, transferenciaId);
    return TransferenciaMensaje.CREADA;
  }

  /** Borra las dos patas a la vez; los saldos vuelven a su valor anterior. */
  async borrar(transferenciaId: string, usuarioId: string) {
    await this.unidadDeTrabajo.ejecutar(async (tx) => {
      const patas = await tx.bloquearTransferencia(transferenciaId, usuarioId);
      if (patas.length === 0) {
        this.logger.warn(`Transferencia ${transferenciaId} no encontrada`);
        throw new NotFoundException('No se ha encontrado la transferencia.');
      }
      for (const id of patas) await tx.borrar(id);
    });

    await this.invalidarCache(usuarioId);
    registrarDato('transferencia_borrada', usuarioId, transferenciaId);
    return 'Se ha borrado la transferencia con éxito';
  }

  private invalidarCache(usuarioId: string) {
    return this.cache.invalidar(usuarioId, 'movimientos', 'cuentas');
  }
}
