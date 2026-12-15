import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { crearApp } from './support/app';

describe('AppController (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => ({ app } = await crearApp()));
  afterAll(() => app.close());

  it('/ (GET)', () => {
    return request(app.getHttpServer()).get('/').expect(302);
  });
});
