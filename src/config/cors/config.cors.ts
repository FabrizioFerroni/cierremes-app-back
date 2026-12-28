import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';
import { configApp } from '../app/config.app';

const METODOS_POR_DEFECTO = 'GET,POST,PUT,PATCH,DELETE,OPTIONS';
const CABECERAS_POR_DEFECTO = 'Content-Type,Authorization,X-Client-Data';

const separar = (valor: string): string[] =>
  valor
    .split(',')
    .map((v) => v.trim())
    .filter((v) => v.length > 0);

/** Opciones de CORS: valores por defecto si faltan las variables, y Retry-After expuesto. */
export const opcionesCors = (): CorsOptions => {
  const cfg = configApp();
  return {
    origin: cfg.frontHost || cfg.appHost,
    credentials: cfg.hostCredentials,
    methods: separar(cfg.hostMethod || METODOS_POR_DEFECTO),
    allowedHeaders: separar(cfg.hostAllowedHeader || CABECERAS_POR_DEFECTO),
    exposedHeaders: ['Retry-After'],
  };
};
