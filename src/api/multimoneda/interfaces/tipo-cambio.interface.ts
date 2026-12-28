export interface DatosTipoCambio {
  usuarioId: string;
  monedaOrigen: string;
  monedaDestino: string;
  fecha: string;
  valor: number;
}

export interface FiltroTipoCambio {
  monedaOrigen?: string;
  monedaDestino?: string;
}

export interface FilaTipoCambio {
  id: string;
  monedaOrigen: string;
  monedaDestino: string;
  fecha: string;
  valor: number;
}

export interface ConteoFilas {
  total: number;
}
