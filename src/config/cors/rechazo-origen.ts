import type { INestApplication } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { opcionesCors } from './config.cors';

/** Mismo origen (p. ej. Swagger servido por la propia API): no es una petición cruzada. */
const esMismoOrigen = (origen: string, host?: string): boolean => {
  try {
    return !!host && new URL(origen).host === host;
  } catch {
    return false;
  }
};

/**
 * Responde 403, sin Access-Control-Allow-Origin, a toda petición (también la preflight)
 * cuyo Origin no esté en FRONT_HOST. Sin Origin (curl, servidor a servidor) no se rechaza.
 */
export const rechazarOrigenNoListado = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  const origen = req.headers.origin;
  if (!origen) return next();
  const listados = opcionesCors().origin as string[];
  if (listados.includes(origen) || esMismoOrigen(origen, req.headers.host)) {
    return next();
  }
  res.status(403).json({ statusCode: 403, message: 'Origen no permitido' });
};

/** Debe registrarse antes de enableCors para que el rechazo no lleve cabeceras CORS. */
export const activarRechazoDeOrigen = (app: INestApplication): void => {
  app.use(rechazarOrigenNoListado);
};
