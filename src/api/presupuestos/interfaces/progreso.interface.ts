import { EstadoPresupuesto } from '../types/progreso.type';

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
