import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { io } from 'socket.io-client';
import Redis from 'ioredis';
import { JwtService } from '@nestjs/jwt';
import { loadEnv, readEnv } from '../src/config/env';
import { realtimeChannel } from '../src/core/realtime';

loadEnv();

describe('realtime relay resilience', () => {
  it('boots within seconds when Redis is unreachable and reports degraded health', async () => {
    const saved = { host: process.env.REDIS_HOST, port: process.env.REDIS_PORT };
    process.env.REDIS_HOST = '127.0.0.1';
    process.env.REDIS_PORT = '1'; // nothing listens here
    try {
      const { AppModule } = await import('../src/app.module');
      const { setupApp } = await import('../src/app.setup');
      const started = Date.now();
      const app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
      setupApp(app);
      await app.init();
      await app.listen(0, '127.0.0.1'); // #112: loopback-only, see test/env.ts
      expect(Date.now() - started).toBeLessThan(10_000);
      const { default: request } = await import('supertest');
      const r = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
      expect(r.body).toMatchObject({ redis: 'down', realtime: 'degraded' });
      await app.close();
    } finally {
      process.env.REDIS_HOST = saved.host ?? '127.0.0.1';
      process.env.REDIS_PORT = saved.port ?? '6379';
    }
  }, 30_000);

  it('drops reserved/invalid bus events and still delivers the next valid one; health reports ok', async () => {
    const { AppModule } = await import('../src/app.module');
    const { setupApp } = await import('../src/app.setup');
    const { runSeed } = await import('../src/database/seeds/seed');
    const { DataSource } = await import('typeorm');
    const app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    setupApp(app);
    await app.listen(0, '127.0.0.1');
    const url = await app.getUrl().then((u) => u.replace('[::1]', '127.0.0.1'));
    await runSeed(app.get(DataSource));
    const token = await app.get(JwtService).signAsync({ sub: '1', org: '7777', orgCode: 'X', role: 'OWNER', perms: [] });
    const s = io(`${url}/realtime`, { auth: { token }, transports: ['websocket'], reconnection: false });
    await new Promise<void>((res, rej) => { s.on('connect', () => res()); s.on('connect_error', rej); });
    const got: unknown[] = [];
    s.on('realtime.ping', (m) => got.push(m));
    const { redis, queuePrefix } = readEnv();
    const raw = new Redis({ host: redis.host, port: redis.port });
    for (const event of ['connect', 'disconnect', 'error', 'newListener', 'removeListener', 'Bad Event', 'x'.repeat(100)]) {
      await raw.publish(realtimeChannel(queuePrefix), JSON.stringify({ organizationId: '7777', event, payload: { message: 'bad' } }));
    }
    await raw.publish(realtimeChannel(queuePrefix), JSON.stringify({ organizationId: '7777', event: 'realtime.ping', payload: { message: 'good' } }));
    // another database's prefix (another worktree's worker) must never reach this API's sockets
    await raw.publish(realtimeChannel(`${queuePrefix}-other-db`), JSON.stringify({ organizationId: '7777', event: 'realtime.ping', payload: { message: 'foreign' } }));
    await raw.publish(realtimeChannel('dtsolar-someone-else'), JSON.stringify({ organizationId: '7777', event: 'realtime.ping', payload: { message: 'foreign' } }));
    await new Promise((r) => setTimeout(r, 600));
    expect(got).toEqual([{ message: 'good' }]);
    const { default: request } = await import('supertest');
    expect((await request(app.getHttpServer()).get('/api/v1/health').expect(200)).body).toMatchObject({ realtime: 'ok' });
    raw.disconnect();
    s.close();
    await app.close();
  });
});
