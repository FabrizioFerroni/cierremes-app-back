import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { HealthStatus } from '@/types/health.type';
import { crearApp } from './support/app';

describe('StatusController (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => ({ app } = await crearApp()));
  afterAll(() => app.close());

  it('/estado (GET)', () => {
    const mockResponse = {
      message: 'Solicitud éxitosa',
      data: {
        status: HealthStatus.AVAILABLE,
      },
      status_code: 200,
    };

    return request(app.getHttpServer())
      .get('/estado')
      .expect(200)
      .expect(mockResponse);
  });
});
