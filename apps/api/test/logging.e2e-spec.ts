import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { loadEnv } from '../src/config/env';

loadEnv();
process.env.LOG_LEVEL = 'debug'; // access lines are `log` level; this file wants to see everything the logger emits
process.env.LOG_FORMAT = 'json';

describe('request logging never leaks secrets', () => {
  it('login with a password, bearer header and cookie: access line present, no secrets anywhere in stdout', async () => {
    const out: string[] = [];
    const spy = jest.spyOn(process.stdout, 'write').mockImplementation(((c: string | Uint8Array) => { out.push(String(c)); return true; }) as never);
    const { AppModule } = await import('../src/app.module');
    const { setupApp } = await import('../src/app.setup');
    const app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    setupApp(app);
    await app.init();
    await app.listen(0, '127.0.0.1'); // #112: loopback-only, see test/env.ts
    try {
      await request(app.getHttpServer()).post('/api/v1/auth/login?token=qs-secret-token')
        .set('Authorization', 'Bearer super-secret-bearer').set('Cookie', 'dt_refresh=super-secret-cookie')
        .send({ organizationCode: 'DTSOLAR', email: 'admin@dtsolar.vn', password: 'super-secret-password' });
    } finally {
      spy.mockRestore();
    }
    const all = out.join('');
    expect(all).toMatch(/"msg":"POST \/api\/v1\/auth\/login \d{3} \d+ms"/);
    expect(all).toMatch(/"requestId":"[0-9a-f-]{36}"/);
    for (const secret of ['super-secret-password', 'super-secret-bearer', 'super-secret-cookie', 'qs-secret-token']) expect(all).not.toContain(secret);
    await app.close();
  });
});
