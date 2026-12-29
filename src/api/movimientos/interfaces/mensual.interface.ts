/** Filtros de la vista mensual (todos opcionales, se combinan con AND). */
export interface FiltrosMensual {
  concepto?: string;
  cuentaId?: string;
  categoriaId?: string;
  tipo?: string;
  estado?: number;
}

export interface AgregadoMensual {
  tipo: string;
  estado: number;
  transferenciaTipo: string | null;
  movimiento: number;
  /** Solo en filas de ajuste (FR-16): aumentar o disminuir. */
  direccion?: string;
}
