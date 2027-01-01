import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ArchivoConciliacionService } from '../service/archivo-conciliacion.service';

/** Borra cada hora los archivos de conciliación con 24 h o más. */
@Injectable()
export class PurgaConciliacionTarea {
  private readonly logger = new Logger(PurgaConciliacionTarea.name, {
    timestamp: true,
  });

  constructor(private readonly archivos: ArchivoConciliacionService) {}

  @Cron('10 * * * *', {
    name: 'purgar-archivos-conciliacion',
    timeZone: 'America/Argentina/Cordoba',
  })
  async purgar(): Promise<void> {
    try {
      const borrados = await this.archivos.purgarVencidos(new Date());
      this.logger.log(`Archivos de conciliación borrados: ${borrados}`);
    } catch (error) {
      this.logger.error(
        `Falló la purga de archivos de conciliación: ${(error as Error).message}`,
      );
    }
  }
}
