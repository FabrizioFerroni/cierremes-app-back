export type EstadoPresupuesto = 'normal' | 'cerca_del_limite' | 'excedido';

export type EntradaProgreso = {
  importeLimite: number;
  importeGastado: number;
  umbralAviso: number;
};

export type Progreso = {
  porcentajeUsado: number;
  importeRestante: number;
  estado: EstadoPresupuesto;
};
