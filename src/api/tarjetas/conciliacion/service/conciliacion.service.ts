import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TipoCuenta } from '@/api/cuentas/utils/cuentas.enum';
import { registrarDato } from '@/shared/registro/eventos-datos';
import { TarjetaErrorMensaje } from '../../messages/tarjetas.messages';
import { TarjetaInterfaceRepository } from '../../repository/tarjeta.interface.repository';
import { compararLineas } from '../domain/comparar-lineas';
import { ArchivoSubido } from '../interfaces/conciliacion.interface';
import { ConciliacionErrorMensaje } from '../messages/conciliacion.messages';
import { parsearCsvResumen } from '../parsers/csv-resumen.parser';
import { parsearXlsxResumen } from '../parsers/xlsx-resumen.parser';
import { ConciliacionInterfaceRepository } from '../repository/conciliacion.interface.repository';
import { validarArchivoResumen } from '../validations/archivo-resumen.validator';
import { ArchivoConciliacionService } from './archivo-conciliacion.service';

/** Concilia un archivo de resumen contra lo que el sistema tiene del período (FR-15.4). */
@Injectable()
export class ConciliacionService {
  constructor(
    @Inject(TarjetaInterfaceRepository)
    private readonly tarjetas: TarjetaInterfaceRepository,
    @Inject(ConciliacionInterfaceRepository)
    private readonly repository: ConciliacionInterfaceRepository,
    private readonly archivos: ArchivoConciliacionService,
  ) {}

  async conciliar(
    usuarioId: string,
    tarjetaId: string,
    resumenId: string,
    archivo: ArchivoSubido,
  ) {
    const tarjeta = await this.tarjetas.tarjetaDelUsuario(tarjetaId, usuarioId);
    if (!tarjeta) {
      throw new NotFoundException(TarjetaErrorMensaje.CARD_NOT_FOUND);
    }
    if (tarjeta.tipo !== TipoCuenta.TARJETA_CREDITO) {
      throw new BadRequestException(TarjetaErrorMensaje.NOT_CREDIT_CARD);
    }
    const resumen = await this.repository.resumenParaConciliar(
      resumenId,
      tarjetaId,
      usuarioId,
    );
    if (!resumen) {
      throw new NotFoundException(TarjetaErrorMensaje.STATEMENT_NOT_FOUND);
    }
    const existente = await this.repository.conciliacionDeResumen(resumenId);
    if (existente) {
      throw new ConflictException(
        `${ConciliacionErrorMensaje.ALREADY_RECONCILED}: ${existente}`,
      );
    }

    const formato = validarArchivoResumen(archivo);
    if (formato === 'pdf') {
      throw new BadRequestException(
        ConciliacionErrorMensaje.FORMAT_UNSUPPORTED,
      );
    }
    const lineasResumen =
      formato === 'xlsx'
        ? await parsearXlsxResumen(archivo.buffer)
        : parsearCsvResumen(archivo.buffer);
    const lineasSistema = await this.repository.lineasDelSistema(
      usuarioId,
      tarjetaId,
      resumen.periodo,
    );
    const diferencias = compararLineas(lineasResumen, lineasSistema);

    const ruta = await this.archivos.guardar(archivo.buffer, new Date());
    try {
      const creada = await this.repository.crearConciliacion({
        usuarioId,
        tarjetaId,
        resumenId,
        formato,
        nombreArchivo: archivo.nombre,
        tamanoBytes: archivo.buffer.length,
        archivoRuta: ruta,
        diferencias,
      });
      if (!creada.creada) {
        await this.archivos.descartar(ruta);
        throw new ConflictException(
          `${ConciliacionErrorMensaje.ALREADY_RECONCILED}: ${creada.id}`,
        );
      }
      registrarDato('conciliacion_resumen_creada', usuarioId, creada.id);
      return { id: creada.id, diferencias };
    } catch (error) {
      await this.archivos.descartar(ruta);
      throw error;
    }
  }
}
