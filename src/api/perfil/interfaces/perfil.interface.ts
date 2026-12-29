import { FormatoFecha } from '../types/formato-fecha.type';

/** Fila de usuarios con solo lo que el perfil puede mostrar. */
export interface FilaPerfil {
  nombre: string;
  apellido: string;
  email: string;
  pais: string | null;
  monedaBase: string;
  zonaHoraria: string;
  formatoFecha: FormatoFecha;
  diaInicioMes: number;
}

/** Datos que guarda la configuración inicial en usuarios. */
export interface DatosConfiguracionInicial {
  monedaBase: string;
  zonaHoraria?: string;
  formatoFecha?: FormatoFecha;
  diaInicioMes?: number;
}

/** Cambios opcionales: lo que no viene no se toca. */
export interface CambiosPerfil {
  nombre?: string;
  apellido?: string;
  pais?: string;
  monedaBase?: string;
  zonaHoraria?: string;
  formatoFecha?: FormatoFecha;
  diaInicioMes?: number;
}
