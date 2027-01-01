export interface ArchivoVigente {
  id: string;
  ruta: string;
  creadaEn: Date;
}

export interface ArchivoConciliacionRepositorio {
  listarArchivosVigentes(): Promise<ArchivoVigente[]>;
  marcarArchivoEliminado(id: string, eliminadoEn: Date): Promise<void>;
}

export const ARCHIVO_CONCILIACION_REPOSITORIO =
  'ARCHIVO_CONCILIACION_REPOSITORIO';
