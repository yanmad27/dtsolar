import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';

describe('auth throttling', () => {
  it('returns 429 after the per-minute limit on login', async () => {
    loadEnv();
    process.env.AUTH_THROTTLE_LIMIT = '3';
    const app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    setupApp(app);
    await app.init();
    try {
      const codes: number[] = [];
      for (let i = 0; i < 5; i++) {
        codes.push((await request(app.getHttpServer()).post('/api/v1/auth/login').send({ organizationCode: 'DTSOLAR', email: 'admin@dtsolar.vn', password: 'sai' })).status);
      }
      expect(codes).toEqual([401, 401, 401, 429, 429]);
      // other routes are not throttled
      await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    } finally {
      await app.close();
    }
  });
});
