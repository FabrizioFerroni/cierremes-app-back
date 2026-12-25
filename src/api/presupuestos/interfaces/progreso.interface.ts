export type EstadoPresupuesto = 'normal' | 'cerca_del_limite' | 'excedido';

export interface EntradaProgreso {
  importeLimite: number;
  importeGastado: number;
  umbralAviso: number;
}

export interface Progreso {
  porcentajeUsado: number;
  importeRestante: number;
  estado: EstadoPresupuesto;
}
