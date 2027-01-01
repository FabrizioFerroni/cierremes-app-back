import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { mkdir, unlink, writeFile } from 'fs/promises';
import { join } from 'path';
import {
  ARCHIVO_CONCILIACION_REPOSITORIO,
  ArchivoConciliacionRepositorio,
} from '../repository/archivo-conciliacion.repository';
import { DIRECTORIO_CONCILIACION } from '../types/conciliacion.type';
import { detectarFormatoArchivo } from '../validations/archivo-resumen.validator';

export const RETENCION_ARCHIVO_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class ArchivoConciliacionService {
  constructor(
    @Inject(ARCHIVO_CONCILIACION_REPOSITORIO)
    private readonly repositorio: ArchivoConciliacionRepositorio,
    @Inject(DIRECTORIO_CONCILIACION)
    private readonly directorio: string,
  ) {}

  async guardar(buffer: Buffer, _creadaEn: Date): Promise<string> {
    await mkdir(this.directorio, { recursive: true });
    // La extensión sale del contenido detectado, nunca del nombre original.
    const formato = detectarFormatoArchivo(buffer);
    const nombre = formato ? `${randomUUID()}.${formato}` : randomUUID();
    const ruta = join(this.directorio, nombre);
    await writeFile(ruta, buffer, { mode: 0o600 });
    return ruta;
  }

  /** Borra un archivo guardado que no llegó a registrarse en la base. */
  async descartar(ruta: string): Promise<void> {
    await unlink(ruta).catch(() => undefined);
  }

  async purgarVencidos(ahora: Date): Promise<number> {
    const vigentes = await this.repositorio.listarArchivosVigentes();
    const vencidos = vigentes.filter(
      (archivo) =>
        ahora.getTime() - archivo.creadaEn.getTime() >= RETENCION_ARCHIVO_MS,
    );
    for (const archivo of vencidos) {
      await unlink(archivo.ruta).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
      });
      await this.repositorio.marcarArchivoEliminado(archivo.id, ahora);
    }
    return vencidos.length;
  }
}
