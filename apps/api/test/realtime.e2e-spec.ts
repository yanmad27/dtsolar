import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { io, type Socket } from 'socket.io-client';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { loadEnv } from '../src/config/env';
import { runSeed } from '../src/database/seeds/seed';
import { RealtimeService } from '../src/realtime/realtime.service';
import { loginToken } from './helpers';

loadEnv();
let app: INestApplication;
let url: string;
const sockets: Socket[] = [];
const connect = (auth?: Record<string, unknown>) => {
  const s = io(`${url}/realtime`, { auth, transports: ['websocket'], reconnection: false });
  sockets.push(s);
  return s;
};
const outcome = (s: Socket) => new Promise<string>((res) => { s.on('connect', () => res('connected')); s.on('connect_error', (e) => res(`error:${e.message}`)); });

beforeAll(async () => {
  const { AppModule } = await import('../src/app.module');
  const { setupApp } = await import('../src/app.setup');
  app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
  setupApp(app);
  await app.listen(0);
  url = await app.getUrl().then((u) => u.replace('[::1]', '127.0.0.1'));
  await runSeed(app.get(DataSource));
});
afterAll(async () => {
  sockets.forEach((s) => s.close());
  await app.close();
});

describe('socket.io /realtime', () => {
  it('rejects a handshake without a token or with a bad token', async () => {
    expect(await outcome(connect())).toBe('error:unauthorized');
    expect(await outcome(connect({ token: 'garbage' }))).toBe('error:unauthorized');
  });

  it('accepts a valid JWT and delivers org-room events only to that org', async () => {
    const a = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
    const b = await loginToken(app, 'DEMO2', 'admin@demo2.vn');
    const sa = connect({ token: a });
    const sb = connect({ token: b });
    expect(await outcome(sa)).toBe('connected');
    expect(await outcome(sb)).toBe('connected');
    const gotA = new Promise((res) => sa.once('ping.test', res));
    let gotB = false;
    sb.on('ping.test', () => { gotB = true; });
    const orgA = (await app.get(DataSource).query("SELECT id FROM organizations WHERE code = 'DTSOLAR'"))[0].id as string;
    app.get(RealtimeService).emitToOrg(String(orgA), 'ping.test', { ok: 1 });
    expect(await gotA).toEqual({ ok: 1 });
    await new Promise((r) => setTimeout(r, 200));
    expect(gotB).toBe(false);
  });

  it('disconnects the socket when its JWT expires', async () => {
    const jwt = app.get(JwtService);
    const token = await jwt.signAsync({ sub: '1', org: '1', orgCode: 'DTSOLAR', role: 'OWNER', perms: [] }, { expiresIn: 2 });
    const s = connect({ token });
    expect(await outcome(s)).toBe('connected');
    const reason = await new Promise<string>((res) => s.on('disconnect', res));
    expect(reason).toBe('io server disconnect');
  });
});
