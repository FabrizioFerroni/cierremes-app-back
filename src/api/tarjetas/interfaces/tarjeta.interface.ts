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
