import { DireccionAjuste } from '../types/ajuste.type';

/** Datos de un ajuste de saldo (FR-16) tal como los guarda el repositorio. */
export interface DatosAjuste {
  cuentaId: string;
  importe: number;
  direccion: DireccionAjuste;
  fecha: Date;
  motivo: string;
  nota?: string | null;
}
