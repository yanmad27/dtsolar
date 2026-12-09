import 'reflect-metadata';
import { readEnv } from '../config/env';
import { AppLogger, requestContextMiddleware } from './logging';
import { runWithContext, setContext } from './request-context';
import { decodeBusMessage, encodeBusMessage } from './realtime';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const BASE = { JWT_SECRET: 'x'.repeat(40), DB_NAME: 'd', DB_USER: 'u', DB_PASSWORD: 'p' };

describe('typed config', () => {
  it('defaults log format by NODE_ENV and validates log options', () => {
    expect(readEnv({ ...BASE, NODE_ENV: 'production' } as never)).toMatchObject({ logFormat: 'json', logLevel: 'log' });
    expect(readEnv({ ...BASE, NODE_ENV: 'development' } as never).logFormat).toBe('pretty');
    expect(readEnv({ ...BASE, LOG_FORMAT: 'json', LOG_LEVEL: 'warn' } as never)).toMatchObject({ logFormat: 'json', logLevel: 'warn' });
    expect(() => readEnv({ ...BASE, LOG_FORMAT: 'xml' } as never)).toThrow(/LOG_FORMAT/);
    expect(() => readEnv({ ...BASE, LOG_LEVEL: 'loud' } as never)).toThrow(/LOG_LEVEL/);
  });

  it('no feature code reads process.env directly (only config, tests and the data-source/seed tooling)', () => {
    const allowed = [/^config\//, /\.spec\.ts$/, /^database\/(data-source|seeds)\//, /^database\/migrations\//, /^core\/logging\.ts$/];
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const n of readdirSync(dir)) {
        const f = join(dir, n);
        if (statSync(f).isDirectory()) walk(f);
        else if (f.endsWith('.ts') && /process\.env/.test(readFileSync(f, 'utf8')) && !allowed.some((r) => r.test(f.slice(join(__dirname, '..').length + 1)))) offenders.push(f);
      }
    };
    walk(join(__dirname, '..'));
    expect(offenders).toEqual([]);
  });
});

describe('structured logging', () => {
  const lines: string[] = [];
  const json = new AppLogger({ format: 'json', level: 'log', sink: (l) => lines.push(l) });
  beforeEach(() => { lines.length = 0; });

  it('emits one JSON object per line with request/org/job ids from the ambient context', () => {
    runWithContext({ requestId: 'req-12345678', jobId: '9', jobName: 'x.y' }, () => {
      setContext({ organizationId: '7' });
      json.log('hello', 'Ctx');
    });
    json.warn('outside', 'Ctx');
    json.debug('hidden by level', 'Ctx');
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0])).toMatchObject({ level: 'log', context: 'Ctx', msg: 'hello', requestId: 'req-12345678', organizationId: '7', jobId: '9', jobName: 'x.y' });
    expect(JSON.parse(lines[1])).not.toHaveProperty('requestId');
  });

  it('keeps error stacks and a pretty format for dev', () => {
    json.error('boom', 'STACK-LINE', 'Errors');
    expect(JSON.parse(lines[0])).toMatchObject({ level: 'error', context: 'Errors', stack: 'STACK-LINE' });
    const pretty: string[] = [];
    new AppLogger({ format: 'pretty', level: 'log', sink: (l) => pretty.push(l) }).log('hi', 'C');
    expect(pretty[0]).toMatch(/LOG +\[C\] hi$/);
  });

  it('middleware sets X-Request-Id (ignores unsafe client values) and logs an access line', () => {
    const out: unknown[] = [];
    const mw = requestContextMiddleware({ log: (m: unknown) => out.push(m) } as never);
    const run = (hdr?: string) => {
      const headers: Record<string, string> = {};
      let finish: () => void = () => undefined;
      const res = { statusCode: 204, setHeader: (k: string, v: string) => { headers[k] = v; }, on: (_e: string, f: () => void) => { finish = f; } };
      mw({ headers: { 'x-request-id': hdr }, method: 'GET', originalUrl: '/a?b=1' } as never, res as never, () => undefined);
      finish();
      return headers['X-Request-Id'];
    };
    expect(run('abc-12345678')).toBe('abc-12345678');
    expect(run('bad id\r\nX: y')).toMatch(/^[0-9a-f-]{36}$/);
    expect(out[0]).toMatch(/^GET \/a 204 \d+ms$/);
  });
});

describe('realtime bus codec', () => {
  it('round-trips and rejects malformed messages', () => {
    const m = { organizationId: '12', event: 'realtime.ping' as const, payload: { message: 'x' } };
    expect(decodeBusMessage(encodeBusMessage(m))).toEqual(m);
    for (const ev of ['connect', 'disconnect', 'error', 'newListener', 'removeListener', 'connect_error', 'Upper', '1x', 'a b', 'x'.repeat(65), '']) {
      expect(decodeBusMessage(JSON.stringify({ organizationId: '1', event: ev, payload: {} }))).toBeNull();
    }
    for (const bad of ['[]', '"str"', '', '{', 'null', '{"organizationId":"a","event":"e"}', '{"organizationId":"1"}', '{"organizationId":1,"event":"e"}']) expect(decodeBusMessage(bad)).toBeNull();
  });
});
