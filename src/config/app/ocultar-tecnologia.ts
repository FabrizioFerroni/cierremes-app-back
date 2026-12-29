import type { INestApplication } from '@nestjs/common';

/** Express no anuncia su tecnología: ninguna respuesta (ni preflight) trae X-Powered-By. */
export const ocultarTecnologia = (app: INestApplication): void => {
  app.getHttpAdapter().getInstance().disable('x-powered-by');
};
