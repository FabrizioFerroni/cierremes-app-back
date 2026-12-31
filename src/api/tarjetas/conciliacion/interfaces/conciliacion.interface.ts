import { Diferencia, FormatoArchivoResumen } from '../types/conciliacion.type';

export interface ArchivoSubido {
  nombre: string;
  buffer: Buffer;
}

export interface ResumenParaConciliar {
  /** Primer día del mes del período del resumen (AAAA-MM-DD). */
  periodo: string;
}

export interface DatosConciliacion {
  usuarioId: string;
  tarjetaId: string;
  resumenId: string;
  formato: FormatoArchivoResumen;
  nombreArchivo: string;
  tamanoBytes: number;
  archivoRuta: string;
  diferencias: Diferencia[];
}

export interface ConciliacionCreada {
  id: string;
  /** false si el resumen ya tenía una conciliación (se devuelve la existente). */
  creada: boolean;
}
