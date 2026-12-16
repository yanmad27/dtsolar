import 'reflect-metadata';
import { Controller, Get, Injectable, type INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { MessageBody, SubscribeMessage, WebSocketGateway, WsException } from '@nestjs/websockets';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { io, type Socket } from 'socket.io-client';
import { DataSource } from 'typeorm';
import { PermissionCode } from '@dt/shared';
import { AuthOnly, CurrentOrg, CurrentUser, Public, RequirePermissions, type AuthUser } from '../src/common/decorators';
import { JwtAuthGuard, TenantGuard } from '../src/common/guards';
import { GatewayGuardCheck, SecureGateway } from '../src/common/ws-security';
import { loadEnv } from '../src/config/env';
import { runSeed } from '../src/database/seeds/seed';
import { REALTIME_NAMESPACE } from '../src/realtime/realtime.gateway';
import { bearer, loginToken } from './helpers';

loadEnv();

// F1: class-level @Public() must never open a handler that declares its own requirement.
@Public()
@Controller('guard-test')
class PublicClassController {
  @Get('open') open() { return { ok: true }; }
  @Get('perm') @RequirePermissions(PermissionCode.FILES_WRITE) perm() { return { ok: true }; }
  @Get('auth') @AuthOnly() auth(@CurrentOrg() org: string) { return { org }; }
}

// F2: socket message handlers (production code adds these to a gateway on /realtime; this one exists only for tests).
@WebSocketGateway({ namespace: REALTIME_NAMESPACE })
@SecureGateway()
@Injectable()
class TestMessageGateway {
  @SubscribeMessage('test.write') @RequirePermissions(PermissionCode.FILES_WRITE)
  write(@CurrentUser() u: AuthUser, @MessageBody() body: { n: number }) { return { org: u.organizationId, n: body?.n }; }
  @SubscribeMessage('test.auth') @AuthOnly()
  auth(@CurrentUser() u: AuthUser) { return { org: u.organizationId }; }
  @SubscribeMessage('test.undeclared')
  undeclared() { return 'should be denied'; }
  @SubscribeMessage('test.ws-error')
  @AuthOnly()
  boom() { throw new WsException({ statusCode: 422, message: 'bad' }); }
}

let app: INestApplication;
let url: string;
const sockets: Socket[] = [];
const connect = async (token: string) => {
  const s = io(`${url}${REALTIME_NAMESPACE}`, { auth: { token }, transports: ['websocket'], reconnection: false });
  sockets.push(s);
  await new Promise<void>((res, rej) => { s.on('connect', () => res()); s.on('connect_error', rej); });
  return s;
};
const call = (s: Socket, ev: string, data: unknown) => new Promise<{ ack?: unknown; exception?: Record<string, unknown> }>((res) => {
  s.once('exception', (exception) => res({ exception }));
  s.emit(ev, data, (ack: unknown) => res({ ack }));
});

beforeAll(async () => {
  const { AppModule } = await import('../src/app.module');
  const { setupApp } = await import('../src/app.setup');
  app = (await Test.createTestingModule({ imports: [AppModule], controllers: [PublicClassController], providers: [TestMessageGateway] }).compile()).createNestApplication();
  setupApp(app);
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl().then((u) => u.replace('[::1]', '127.0.0.1'));
  await runSeed(app.get(DataSource));
});
afterAll(async () => {
  sockets.forEach((s) => s.close());
  await app.close();
});

describe('F1: class-level @Public does not override handler-level requirements', () => {
  it('handler without its own metadata stays public', async () => {
    await request(app.getHttpServer()).get('/api/v1/guard-test/open').expect(200);
  });
  it('@RequirePermissions on the handler: 401 anonymous, 403 without the permission, 200 with it', async () => {
    const http = request(app.getHttpServer());
    await http.get('/api/v1/guard-test/perm').expect(401);
    await http.get('/api/v1/guard-test/perm').set(bearer(await loginToken(app, 'DTSOLAR', 'viewer@dtsolar.vn'))).expect(403);
    await http.get('/api/v1/guard-test/perm').set(bearer(await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn'))).expect(200);
  });
  it('@AuthOnly on the handler: 401 anonymous, 200 for any authenticated user', async () => {
    const http = request(app.getHttpServer());
    await http.get('/api/v1/guard-test/auth').expect(401);
    const r = await http.get('/api/v1/guard-test/auth').set(bearer(await loginToken(app, 'DTSOLAR', 'viewer@dtsolar.vn'))).expect(200);
    expect(r.body.org).toMatch(/^\d+$/);
  });
});

describe('access-token shape (#98): a validly signed JWT with the wrong shape is a 401 on HTTP', () => {
  it('rejects bad shapes with the normal 401 body; a real access token still passes', async () => {
    const jwt = app.get(JwtService);
    const good = { sub: '1', org: '1', orgCode: 'X', demo: false, role: 'admin', perms: [] as string[] };
    const bad: Record<string, Record<string, unknown>> = {
      'non-decimal sub': { ...good, sub: 'abc' },
      'no org': { ...good, org: undefined },
      'no perms': { ...good, perms: undefined },
      'perms not an array': { ...good, perms: 'files:write' },
      'no role': { ...good, role: undefined },
    };
    for (const [name, payload] of Object.entries(bad)) {
      const r = await request(app.getHttpServer()).get('/api/v1/guard-test/auth').set(bearer(await jwt.signAsync(payload))).expect(401);
      expect({ name, ...r.body }).toMatchObject({ name, statusCode: 401, error: expect.any(String), message: expect.any(String) });
    }
    await request(app.getHttpServer()).get('/api/v1/guard-test/auth').set(bearer(await jwt.signAsync(good))).expect(200);
  });
});

describe('F2: guards are ws-aware (socket message handlers)', () => {
  it('runs JWT + tenant + permission checks from socket data on every message', async () => {
    const owner = await connect(await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn'));
    const viewer = await connect(await loginToken(app, 'DTSOLAR', 'viewer@dtsolar.vn'));
    const other = await connect(await loginToken(app, 'DEMO2', 'admin@demo2.vn'));
    const ds = app.get(DataSource);
    const idOf = async (code: string) => String((await ds.query('SELECT id FROM organizations WHERE code = $1', [code]))[0].id);

    const ok = await call(owner, 'test.write', { n: 7 });
    expect(ok.ack).toEqual({ org: await idOf('DTSOLAR'), n: 7 }); // tenant from the verified token, not from the message
    expect((await call(other, 'test.write', { n: 1 })).ack).toMatchObject({ org: await idOf('DEMO2') });

    const denied = await call(viewer, 'test.write', { n: 1 });
    expect(denied.ack).toBeUndefined();
    expect(denied.exception).toMatchObject({ statusCode: 403, error: 'Forbidden' });

    expect((await call(viewer, 'test.auth', {})).ack).toMatchObject({ org: await idOf('DTSOLAR') }); // @AuthOnly: any authenticated user

    const undeclared = await call(owner, 'test.undeclared', {}); // default-deny also applies to sockets
    expect(undeclared.exception).toMatchObject({ statusCode: 403 });
    expect((await call(owner, 'test.ws-error', {})).exception).toMatchObject({ statusCode: 422, message: 'bad' });
  });

  it('JwtAuthGuard/TenantGuard on a socket context: missing user → 401, expired token → disconnect', async () => {
    const jwt = new JwtAuthGuard(new Reflector(), app.get(JwtService));
    const tenant = new TenantGuard(new Reflector());
    const handler = () => undefined;
    class Cls {}
    const ctxFor = (socket: object) => ({
      getType: () => 'ws', getHandler: () => handler, getClass: () => Cls,
      switchToWs: () => ({ getClient: () => socket }),
    }) as never;
    const noUser = ctxFor({ data: {} });
    await expect(jwt.canActivate(noUser)).rejects.toMatchObject({ error: expect.objectContaining({ statusCode: 401 }) });
    expect(() => tenant.canActivate(noUser)).toThrow(WsException);
    const disconnect = jest.fn();
    const expired = ctxFor({ data: { user: { organizationId: '1', userId: '1' }, expMs: Date.now() - 1 }, disconnect });
    await expect(jwt.canActivate(expired)).rejects.toBeInstanceOf(WsException);
    expect(disconnect).toHaveBeenCalledWith(true);
    const live = { data: { user: { organizationId: '5', userId: '1' }, expMs: Date.now() + 60_000 }, disconnect };
    await expect(jwt.canActivate(ctxFor(live))).resolves.toBe(true);
    expect(tenant.canActivate(ctxFor(live))).toBe(true);
    expect((live.data as { tenant?: unknown }).tenant).toEqual({ organizationId: '5' });
  });
});

describe('F2: a gateway with message handlers but without @SecureGateway() refuses to boot', () => {
  it('GatewayGuardCheck throws', async () => {
    @WebSocketGateway({ namespace: '/unsafe' })
    class Unsafe { @SubscribeMessage('x') x() { return 1; } }
    const check = (cls: unknown) => new GatewayGuardCheck({ getProviders: () => [{ metatype: cls }] } as never);
    expect(() => check(Unsafe).onModuleInit()).toThrow(/Unsafe.*@SecureGateway/);
    expect(() => check(TestMessageGateway).onModuleInit()).not.toThrow();
    // inherited @SubscribeMessage handlers count too
    class BaseHandlers { @SubscribeMessage('inherited') h() { return 1; } }
    @WebSocketGateway({ namespace: '/sub' })
    class Sub extends BaseHandlers {}
    expect(() => check(Sub).onModuleInit()).toThrow(/Sub.*@SecureGateway/);
  });
});
