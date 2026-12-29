import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';
import { configApp } from '../app/config.app';

const METODOS_POR_DEFECTO = 'GET,POST,PUT,PATCH,DELETE,OPTIONS';
const CABECERA_CIFRADO = 'X-Client-Data';
const CABECERAS_POR_DEFECTO = `Content-Type,Authorization,${CABECERA_CIFRADO}`;

const separar = (valor: string): string[] =>
  valor
    .split(',')
    .map((v) => v.trim())
    .filter((v) => v.length > 0);

/** X-Client-Data (cifrado FR-20) siempre permitida: sin ella el login no funciona. */
const conCabeceraDeCifrado = (cabeceras: string[]): string[] =>
  cabeceras.some((c) => c.toLowerCase() === CABECERA_CIFRADO.toLowerCase())
    ? cabeceras
    : [...cabeceras, CABECERA_CIFRADO];

/** FRONT_HOST admite varios orígenes separados por coma; solo se responde con el que coincide. */
const origenesPermitidos = (valor: string): string[] => {
  const lista = separar(valor);
  return lista.length > 0 ? lista : separar(configApp().appHost);
};

/** Opciones de CORS: valores por defecto si faltan las variables, y Retry-After expuesto. */
export const opcionesCors = (): CorsOptions => {
  const cfg = configApp();
  return {
    origin: origenesPermitidos(cfg.frontHost || cfg.appHost),
    credentials: cfg.hostCredentials,
    methods: separar(cfg.hostMethod || METODOS_POR_DEFECTO),
    allowedHeaders: conCabeceraDeCifrado(
      separar(cfg.hostAllowedHeader || CABECERAS_POR_DEFECTO),
    ),
    exposedHeaders: ['Retry-After'],
  };
};
