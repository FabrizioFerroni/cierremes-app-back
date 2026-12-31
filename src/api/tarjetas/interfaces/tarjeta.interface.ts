import { MonedaCompra } from '../types/tarjeta.type';

export interface TarjetaDelUsuario {
  tipo: string;
}

export interface DatosCompra {
  tarjetaId: string;
  comercio: string;
  fecha: string;
  categoriaId: string;
  moneda: MonedaCompra;
  total: number;
  cantidadCuotas: number;
}

export interface DatosCalendario {
  periodo: string;
  fechaCierre: string;
  fechaVencimiento: string;
}

export interface EstadoCompra {
  estado: string;
  cuotasPagadas: number;
}

export interface DatosSuscripcion {
  tarjetaId: string;
  concepto: string;
  categoriaId: string;
  moneda: MonedaCompra;
  importe: number;
  fechaInicio: string;
}

export interface ResumenDelUsuario {
  estado: string;
  fechaCierre: string;
  /** Saldo de cierre en USD aún sin cancelar con pagos. */
  pendienteUsd: number;
}

export interface CuentaDeOrigen {
  tipo: string;
  moneda: string;
}

export interface DatosPago {
  tarjetaId: string;
  resumenId: string;
  cuentaOrigenId: string;
  monedaOrigen: string;
  importePagado: number;
  monedaAplicada: MonedaCompra;
  importeAplicado: number;
  tipoCambio: number;
  fecha: string;
}

export interface ResumenGenerado {
  id: string;
  /** false si el período ya tenía resumen (no se duplica). */
  creado: boolean;
}
