export type FormatoArchivoResumen = 'pdf' | 'csv' | 'xlsx';

export type LineaResumen = {
  fecha: string;
  comercio: string;
  monto: number;
};

export type LineaSistema = {
  id: string;
  fecha: string;
  comercio: string;
  monto: number;
  origen: 'consumo' | 'cuota';
};

export type TipoDiferencia =
  | 'faltante_en_sistema'
  | 'faltante_en_resumen'
  | 'monto_distinto'
  | 'fecha_distinta';

export type Diferencia =
  | { tipo: 'faltante_en_sistema'; linea_resumen: LineaResumen }
  | { tipo: 'faltante_en_resumen'; linea_sistema_id: string }
  | {
      tipo: 'monto_distinto';
      linea_resumen: LineaResumen;
      linea_sistema_id: string;
      monto_resumen: number;
      monto_sistema: number;
    }
  | {
      tipo: 'fecha_distinta';
      linea_resumen: LineaResumen;
      linea_sistema_id: string;
      fecha_resumen: string;
      fecha_sistema: string;
    };

export const DIRECTORIO_CONCILIACION = 'DIRECTORIO_CONCILIACION';
