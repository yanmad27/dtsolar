import 'reflect-metadata';
import { readEnv } from '../config/env';
import { Logger } from '@nestjs/common';
import { HttpException } from '@nestjs/common';
import { AppLogger, requestContextMiddleware, setLogTraceProvider, type LogRecord } from './logging';
import { QueueProcessor, QueueProducer, setJobContextPropagator, type JobHandler } from './queue';
import { AllExceptionsFilter } from '../common/http-exception.filter';
import { currentContext } from './request-context';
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

describe('tracing: redaction in the logger, onRecord hook, session id', () => {
  const lines: string[] = [];
  const recs: LogRecord[] = [];
  const log = new AppLogger({ format: 'json', level: 'log', sink: (l) => lines.push(l), onRecord: (r) => { recs.push(r); } });
  beforeEach(() => { lines.length = 0; recs.length = 0; });

  it('never prints a Bearer token or a password value (msg, fields, stack)', () => {
    log.log('auth header Authorization: Bearer abc.def.ghi and password=hunter2', { password: 'hunter2', headers: { authorization: 'Bearer SECRETTOKEN1' }, ok: 1 }, 'Ctx');
    log.error('failed', 'Error: x token=SECRETTOKEN2\n  at y', 'Ctx');
    const all = lines.join('\n') + JSON.stringify(recs);
    for (const leak of ['hunter2', 'SECRETTOKEN1', 'SECRETTOKEN2', 'abc.def.ghi']) expect(all).not.toContain(leak);
    expect(JSON.parse(lines[0]).fields).toEqual({ password: '[REDACTED]', headers: { authorization: '[REDACTED]' }, ok: 1 });
  });

  it('onRecord gets the redacted record with context ids; a throwing or re-entrant hook cannot break logging', () => {
    runWithContext({ requestId: 'req-12345678', sessionId: 'sess-12345678' }, () => log.warn('w', { status: 500 }, 'C'));
    expect(recs[0]).toMatchObject({ level: 'warn', msg: 'w', requestId: 'req-12345678', sessionId: 'sess-12345678', fields: { status: 500 } });
    expect(JSON.parse(lines[0])).toMatchObject({ sessionId: 'sess-12345678', fields: { status: 500 } });
    let depth = 0;
    const re: AppLogger = new AppLogger({ format: 'json', level: 'log', sink: () => undefined, onRecord: () => { depth++; re.log('inside hook'); throw new Error('boom'); } });
    expect(() => re.log('x')).not.toThrow();
    expect(depth).toBe(1);
    const rej = new AppLogger({ format: 'json', level: 'log', sink: () => undefined, onRecord: () => Promise.reject(new Error('async boom')) });
    expect(() => rej.log('x')).not.toThrow();
  });

  it('an async hook that logs after an await is not re-entered', async () => {
    let calls = 0;
    const l: AppLogger = new AppLogger({ format: 'json', level: 'log', sink: () => undefined, onRecord: async () => { calls++; await Promise.resolve(); l.log('from hook'); } });
    l.log('x');
    await new Promise((r) => setTimeout(r, 10));
    expect(calls).toBe(1);
  });

  it('keeps long stacks (8000) while msg is capped', () => {
    log.error('boom', `Error: x\n${'at f (file.ts:1:1)\n'.repeat(300)}`, 'C');
    expect(JSON.parse(lines[0]).stack.length).toBeGreaterThan(4000);
  });

  it('middleware keeps a safe X-Session-Id in the context and the access line carries fields', () => {
    const out: unknown[][] = [];
    const seen: (string | undefined)[] = [];
    const mw = requestContextMiddleware({ log: (...a: unknown[]) => out.push(a) } as never);
    const run = (sid?: string) => {
      let finish: () => void = () => undefined;
      const res = { statusCode: 200, setHeader: () => undefined, on: (_e: string, f: () => void) => { finish = f; } };
      mw({ headers: { 'x-session-id': sid }, method: 'GET', originalUrl: '/a?b=1' } as never, res as never, () => seen.push(currentContext()?.sessionId));
      finish();
    };
    run('sess-12345678'); run('bad id\r\n');
    expect(seen).toEqual(['sess-12345678', undefined]);
    expect(out[0][1]).toMatchObject({ method: 'GET', path: '/a', status: 200 });
  });
});

describe('tracing: queue round trip, failed-job log, exception filter', () => {
  class P extends QueueProducer {
    constructor() { super('x', { redis: {}, queuePrefix: 'p' } as never); }
  }
  const makeProducer = (added: { name: string; data: Record<string, unknown> }[]) => {
    const p = Object.create(P.prototype) as { queue: unknown; enqueue: (n: string, d: object, o?: object) => Promise<string> };
    p.queue = { add: async (name: string, data: Record<string, unknown>) => { added.push({ name, data }); return { id: 5 }; } };
    return p;
  };
  const seen: unknown[] = [];
  class W extends QueueProcessor {
    protected readonly queueName = 'x';
    protected readonly handlers: Record<string, JobHandler<never, unknown>> = { t: (async () => { seen.push({ ...currentContext() }); }) as never };
    constructor() { super({ redis: {}, queuePrefix: 'p' } as never); }
  }

  it('enqueue copies requestId/userId/sessionId from the context (never from input) and run() restores them', async () => {
    const added: { name: string; data: Record<string, unknown> }[] = [];
    const p = makeProducer(added);
    await runWithContext({ requestId: 'req-12345678', userId: '42', sessionId: 'sess-12345678' }, () =>
      (p as never as { enqueue: (n: string, d: object, o: object) => Promise<string> }).enqueue('t', { userId: '999', sessionId: 'evil-input', x: 1 }, { user: { organizationId: '7' } }));
    expect(added[0].data).toMatchObject({ x: 1, organizationId: '7', requestId: 'req-12345678', userId: '42', sessionId: 'sess-12345678' });
    const w = Object.create(W.prototype) as W;
    (w as unknown as { handlers: unknown }).handlers = { t: async () => { seen.push({ ...currentContext() }); } };
    await w.run({ id: 5, name: 't', data: added[0].data } as never);
    expect(seen[0]).toMatchObject({ requestId: 'req-12345678', userId: '42', sessionId: 'sess-12345678', organizationId: '7', jobId: '5', jobName: 't' });
  });

  it('middleware -> setContext (guard) -> enqueue carries requestId, userId and org end to end', async () => {
    const added: { name: string; data: Record<string, unknown> }[] = [];
    const p = makeProducer(added) as never as { enqueue: (n: string, d: object, o: object) => Promise<string> };
    const mw = requestContextMiddleware({ log: () => undefined } as never);
    const res = { statusCode: 200, setHeader: () => undefined, on: () => undefined };
    await new Promise<void>((done) => mw({ headers: { 'x-request-id': 'req-abcdefgh', 'x-session-id': 'sess-abcdefgh' }, method: 'POST', originalUrl: '/x' } as never, res as never, () => {
      setContext({ userId: '42', organizationId: '7' });
      void p.enqueue('t', {}, { user: { organizationId: '7' } }).then(() => done());
    }));
    expect(added[0].data).toMatchObject({ requestId: 'req-abcdefgh', sessionId: 'sess-abcdefgh', userId: '42', organizationId: '7' });
  });

  it('completed/failed worker lines carry the requestId and redact secrets in the error', () => {
    const lines: string[] = [];
    Logger.overrideLogger(new AppLogger({ format: 'json', level: 'log', sink: (l) => lines.push(l) }));
    const w = Object.create(W.prototype) as W;
    (w as unknown as { log: Logger }).log = new Logger('W');
    const job = { id: 5, name: 't', attemptsMade: 1, opts: { attempts: 3 }, data: { requestId: 'req-12345678', organizationId: '7' } } as never;
    w.logCompleted(job);
    w.logFailed(job, new Error('boom password=hunter2'));
    expect(lines.map((l) => JSON.parse(l))).toEqual([
      expect.objectContaining({ requestId: 'req-12345678', jobId: '5', msg: 'job t#5 completed' }),
      expect.objectContaining({ level: 'error', requestId: 'req-12345678', organizationId: '7' }),
    ]);
    expect(lines[1]).not.toContain('hunter2');
  });

  it('exception filter puts the request id in the body as traceId (and omits it outside a context)', () => {
    const f = new AllExceptionsFilter();
    const call = (ex: unknown) => {
      let body: Record<string, unknown> = {};
      const res = { status: () => ({ json: (b: Record<string, unknown>) => { body = b; } }) };
      f.catch(ex, { getType: () => 'http', switchToHttp: () => ({ getResponse: () => res }) } as never);
      return body;
    };
    expect(runWithContext({ requestId: 'req-12345678' }, () => call(new HttpException('nope', 404)))).toMatchObject({ statusCode: 404, traceId: 'req-12345678' });
    expect(runWithContext({ requestId: 'req-12345678' }, () => call(new Error('x')))).toMatchObject({ statusCode: 500, traceId: 'req-12345678' });
    expect(call(new HttpException('nope', 404))).not.toHaveProperty('traceId');
    const perr = (o: Record<string, unknown>) => Object.assign(new Error('raw parser detail'), o);
    expect(call(perr({ status: 413, type: 'entity.too.large', expose: true }))).toMatchObject({ statusCode: 413, message: 'Dữ liệu gửi lên quá lớn' });
    expect(call(perr({ statusCode: 400, type: 'entity.parse.failed' }))).toMatchObject({ statusCode: 400, message: 'Dữ liệu gửi lên không hợp lệ' });
    expect(call(perr({ status: 415, expose: true, type: 'encoding.unsupported' }))).toMatchObject({ statusCode: 415 });
    expect(call(perr({ status: 400 }))).toMatchObject({ statusCode: 500 });
    expect(call(perr({ status: 400, expose: 'yes' }))).toMatchObject({ statusCode: 500 });
    expect(call(perr({ status: 500, expose: true }))).toMatchObject({ statusCode: 500 });
    expect(JSON.stringify(call(perr({ status: 400, expose: true })))).not.toContain('raw parser detail');
    expect(call(perr({ status: 431, expose: true }))).toMatchObject({ statusCode: 431, error: 'Request Header Fields Too Large' });
    expect(call(perr({ status: 415, expose: true }))).toMatchObject({ statusCode: 415, error: 'Unsupported Media Type' });
    expect(call(perr({ status: 418, expose: true }))).toMatchObject({ statusCode: 418, error: 'Error' });
    // non-http contexts are rethrown untouched; an already-sent response is not written again
    const ws = new Error('ws');
    expect(() => f.catch(ws, { getType: () => 'ws' } as never)).toThrow(ws);
    const status = jest.fn();
    f.catch(new Error('late'), { getType: () => 'http', switchToHttp: () => ({ getResponse: () => ({ headersSent: true, status }) }) } as never);
    expect(status).not.toHaveBeenCalled();
  });
});

describe('trace-context hooks (#305)', () => {
  afterEach(() => { setLogTraceProvider(undefined); setJobContextPropagator(undefined); });
  const make = (format: 'json' | 'pretty' = 'json') => {
    const lines: string[] = [];
    return { lines, log: new AppLogger({ format, level: 'log', sink: (l) => lines.push(l) }) };
  };

  it('logging: default output has no traceId/spanId', () => {
    const { lines, log } = make();
    log.log('hi', { a: 1 }, 'C');
    expect(Object.keys(JSON.parse(lines[0])).sort()).toEqual(['context', 'fields', 'level', 'msg', 'ts']);
  });
  it('logging: provider values are added in json and pretty; undefined/empty adds nothing', () => {
    const { lines, log } = make();
    let v: { traceId?: string; spanId?: string } | undefined = { traceId: 'a'.repeat(32), spanId: 'b'.repeat(16) };
    setLogTraceProvider(() => v);
    log.log('hi', 'C');
    expect(JSON.parse(lines[0])).toMatchObject({ traceId: 'a'.repeat(32), spanId: 'b'.repeat(16), msg: 'hi' });
    v = undefined; log.log('x', 'C'); v = {}; log.log('y', 'C');
    expect(JSON.parse(lines[1])).not.toHaveProperty('traceId');
    expect(JSON.parse(lines[2])).not.toHaveProperty('spanId');
    const p = make('pretty'); v = { traceId: 't1', spanId: 's1' };
    p.log.log('hi', 'C');
    expect(p.lines[0]).toContain('trace=t1 span=s1');
  });
  it('logging: requestId stays and onRecord is unchanged; a throwing provider never breaks logging', () => {
    const recs: LogRecord[] = []; const lines: string[] = [];
    const log = new AppLogger({ format: 'json', level: 'log', sink: (l) => lines.push(l), onRecord: (r) => { recs.push(r); } });
    setLogTraceProvider(() => ({ traceId: 'tt' }));
    runWithContext({ requestId: 'req-12345678' }, () => log.log('hi', 'C'));
    expect(JSON.parse(lines[0])).toMatchObject({ requestId: 'req-12345678', traceId: 'tt' });
    expect(recs[0]).toMatchObject({ requestId: 'req-12345678' });
    expect(recs[0]).toMatchObject({ traceId: 'tt' }); // #390: records carry the active trace ids too
    setLogTraceProvider(() => { throw new Error('boom'); });
    log.log('still', 'C');
    expect(JSON.parse(lines[1])).toMatchObject({ msg: 'still' });
    expect(JSON.parse(lines[1])).not.toHaveProperty('traceId');
  });

  class P extends QueueProducer { constructor() { super('x', { redis: {}, queuePrefix: 'p' } as never); } }
  const enqueue = async (): Promise<Record<string, unknown>> => {
    let data: Record<string, unknown> = {};
    const p = Object.create(P.prototype) as { queue: unknown; enqueue: (n: string, d: object, o?: object) => Promise<string> };
    p.queue = { add: async (_n: string, d: Record<string, unknown>) => { data = d; return { id: 5 }; } };
    await p.enqueue('t', { x: 1 });
    return data;
  };
  class W extends QueueProcessor {
    protected readonly queueName = 'x';
    protected readonly handlers: Record<string, JobHandler<never, unknown>> = {};
    constructor() { super({ redis: {}, queuePrefix: 'p' } as never); }
  }
  const worker = (fn: () => unknown) => {
    const w = Object.create(W.prototype) as W;
    (w as unknown as { handlers: unknown }).handlers = { t: async () => fn() };
    return w;
  };

  it('queue: default adds no traceCarrier and the job runs', async () => {
    expect(await enqueue()).not.toHaveProperty('traceCarrier');
    let ran = false;
    await worker(() => { ran = true; }).run({ id: 5, name: 't', data: { traceCarrier: { a: 'b' } } } as never);
    expect(ran).toBe(true);
  });
  it('queue: carrier injected on enqueue and extract wraps the job handler', async () => {
    const calls: string[] = [];
    let active = '';
    setJobContextPropagator({ inject: () => ({ traceparent: 'tp-1' }), extract: (c, run) => { calls.push(c.traceparent); active = c.traceparent; try { return run(); } finally { active = ''; } } });
    const data = await enqueue();
    expect(data).toMatchObject({ x: 1, traceCarrier: { traceparent: 'tp-1' } });
    let seenInside = '';
    await worker(() => { seenInside = active; }).run({ id: 5, name: 't', data } as never);
    expect(calls).toEqual(['tp-1']);
    expect(seenInside).toBe('tp-1');
  });
  it('queue: throwing/non-running propagator never breaks enqueue or the job; handler errors still propagate', async () => {
    setJobContextPropagator({ inject: () => { throw new Error('i'); }, extract: () => { throw new Error('e'); } });
    expect(await enqueue()).not.toHaveProperty('traceCarrier');
    let n = 0;
    await worker(() => { n++; }).run({ id: 5, name: 't', data: { traceCarrier: { a: 'b' } } } as never);
    expect(n).toBe(1);
    setJobContextPropagator({ inject: () => undefined, extract: () => undefined as never });
    await worker(() => { n++; }).run({ id: 5, name: 't', data: { traceCarrier: { a: 'b' } } } as never);
    expect(n).toBe(2);
    setJobContextPropagator({ inject: () => undefined, extract: (_c, run) => run() });
    await expect(worker(() => { throw new Error('handler'); }).run({ id: 5, name: 't', data: { traceCarrier: { a: 'b' } } } as never)).rejects.toThrow('handler');
  });
});
