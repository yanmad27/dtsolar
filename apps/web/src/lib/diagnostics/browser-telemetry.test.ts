// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enqueue, flush, queueLength, recordFetchError, recordJsError, startBrowserTelemetry, templatePath, TELEMETRY_URL } from './browser-telemetry';
import { installDiagnostics, uninstallDiagnostics } from './capture';

let token: string | null = 'tok-abc';
let stop: () => void;
let sent: { url: string; init: RequestInit; events: Array<Record<string, unknown>> }[] = [];
const realFetch = window.fetch;
const mockFetch = (impl?: () => Promise<Response>) => {
  window.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({ url: String(input), init: init ?? {}, events: (JSON.parse(String(init?.body ?? '{"events":[]}')) as { events: [] }).events });
    return impl ? impl() : new Response(null, { status: 204 });
  }) as typeof fetch;
};
const fe = (n = 0) => ({ kind: 'fetch_error' as const, ts: new Date().toISOString(), method: 'GET', path: `/api/v1/x${n}` });

beforeEach(() => { token = 'tok-abc'; sent = []; vi.stubEnv('NEXT_PUBLIC_BROWSER_TELEMETRY', ''); mockFetch(); stop = startBrowserTelemetry(() => token); });
afterEach(() => { stop(); uninstallDiagnostics(); window.fetch = realFetch; vi.unstubAllEnvs(); });

describe('queue', () => {
  it('is bounded to 100 and drops the oldest', () => {
    for (let i = 0; i < 130; i++) enqueue(fe(i));
    expect(queueLength()).toBe(100);
    flush(); flush();
    const paths = sent.flatMap((s) => s.events.map((e) => e.path));
    expect(paths[0]).toBe('/api/v1/x30');
    expect(paths.at(-1)).toBe('/api/v1/x129');
  });
  it('batches ≤50 events, takes the queue once, and uses keepalive + Bearer on the same-origin url', () => {
    for (let i = 0; i < 100; i++) enqueue(fe(i));
    flush(); flush();
    expect(sent.map((s) => s.events.length)).toEqual([50, 50]);
    expect(sent[0].url).toBe(TELEMETRY_URL);
    expect(sent[0].init.keepalive).toBe(true);
    expect((sent[0].init.headers as Record<string, string>)['X-Session-Id']).toMatch(/^[\w.:-]{8,64}$/);
    expect((sent[0].init.headers as Record<string, string>).Authorization).toBe('Bearer tok-abc');
    for (const s of sent) expect(JSON.stringify({ events: s.events }).length).toBeLessThan(32 * 1024);
  });
});

describe('byte budget and keepalive', () => {
  it('measures real UTF-8 bytes: every body ≤ 24 KB with multibyte Vietnamese text, one request per flush', () => {
    const vi3 = 'Lỗi không tải được biểu đồ sản lượng điện mặt trời ở công trình ';
    for (let i = 0; i < 50; i++) recordJsError('Error', `#${i} ${vi3.repeat(8)}`, `E\n${'  at hàm_số_ệ (http://l/ứng-dụng.js:1:1)\n'.repeat(5)}`);
    expect(queueLength()).toBe(50);
    let flushes = 0;
    while (queueLength() > 0 && flushes < 50) { const before = sent.length; flush(); flushes++; expect(sent.length - before).toBeLessThanOrEqual(1); }
    expect(sent.length).toBeGreaterThan(1);
    let total = 0;
    for (const s of sent) {
      expect(new TextEncoder().encode(String(s.init.body)).length).toBeLessThanOrEqual(24 * 1024);
      expect(s.init.keepalive).toBe(true);
      total += s.events.length;
    }
    expect(total).toBe(50);
  });
  it('a flush issues at most one keepalive request, leaving the rest queued', () => {
    for (let i = 0; i < 100; i++) enqueue(fe(i));
    flush();
    expect(sent).toHaveLength(1);
    expect(queueLength()).toBe(50);
    window.dispatchEvent(new Event('pagehide'));
    expect(sent).toHaveLength(2);
  });
});

describe('logged out', () => {
  it('queues nothing and sends nothing', () => {
    token = null;
    enqueue(fe()); recordJsError('Error', 'boom');
    expect(queueLength()).toBe(0);
    flush();
    expect(sent).toHaveLength(0);
  });
  it('clears what was queued once the user logs out', () => {
    enqueue(fe());
    token = null;
    flush();
    expect(sent).toHaveLength(0);
    token = 'tok-abc';
    flush();
    expect(sent).toHaveLength(0);
  });
});

describe('failures are swallowed', () => {
  for (const [name, impl] of [['403', () => Promise.resolve(new Response(null, { status: 403 }))], ['429', () => Promise.resolve(new Response(null, { status: 429 }))], ['network', () => Promise.reject(new TypeError('down'))]] as const) {
    it(`${name}: no throw, no retry`, async () => {
      mockFetch(impl);
      enqueue(fe());
      expect(() => flush()).not.toThrow();
      await Promise.resolve();
      flush();
      expect(sent).toHaveLength(1);
    });
  }
  it('a synchronous fetch throw is swallowed', () => {
    window.fetch = (() => { throw new Error('x'); }) as typeof fetch;
    enqueue(fe());
    expect(() => flush()).not.toThrow();
  });
});

describe('no feedback loop', () => {
  it('the telemetry POST is neither wrapped nor reported, even when it fails', async () => {
    const calls: Headers[] = [];
    window.fetch = vi.fn(async (_i: RequestInfo | URL, init?: RequestInit) => { calls.push(new Headers(init?.headers)); return new Response(null, { status: 500 }); }) as typeof fetch;
    installDiagnostics();
    await window.fetch(TELEMETRY_URL, { method: 'POST', headers: { Authorization: 'Bearer t' } });
    expect(calls[0].get('X-Request-Id')).toBeNull();
    expect(calls[0].get('traceparent')).toBeNull();
    expect(queueLength()).toBe(0);
    recordFetchError({ method: 'POST', url: new URL(TELEMETRY_URL, 'http://l'), status: 500, durationMs: 1, requestId: 'r', traceId: 'a'.repeat(32), spanId: 'b'.repeat(16) });
    expect(queueLength()).toBe(0);
  });
});

describe('fetch_error', () => {
  it('records 5xx and network errors with the sent ids; ignores 4xx; templates the path', async () => {
    let tp = '';
    let rid = '';
    let posted = '';
    window.fetch = vi.fn(async (_i: RequestInfo | URL, init?: RequestInit) => {
      const h = new Headers(init?.headers);
      if (String(_i) === TELEMETRY_URL) { posted = String(init?.body); return new Response(null, { status: 204 }); }
      tp = h.get('traceparent')!; rid = h.get('X-Request-Id')!;
      return new Response(null, { status: 503 });
    }) as typeof fetch;
    installDiagnostics();
    await window.fetch('/api/v1/sites/123/devices?token=secret');
    await window.fetch('/api/v1/sites/123/devices');
    expect(queueLength()).toBe(2);
    flush();
    // flush used the (mocked) wrapped fetch and is not queued again
    expect(queueLength()).toBe(0);
    const body = JSON.parse(posted) as { events: Array<Record<string, unknown>> };
    const [, traceId, spanId] = tp.split('-');
    expect(body.events[1]).toMatchObject({ kind: 'fetch_error', status: 503, path: '/api/v1/sites/:id/devices', traceId, spanId });
    expect(JSON.stringify(body)).not.toContain('secret');
    expect(typeof body.events[0].requestId).toBe('string');
    expect(rid).toBeTruthy();
    window.fetch = vi.fn(async () => new Response(null, { status: 404 })) as typeof fetch;
    uninstallDiagnostics(); installDiagnostics();
    await window.fetch('/api/v1/x');
    expect(queueLength()).toBe(0);
    window.fetch = vi.fn(async () => { throw new TypeError('down'); }) as typeof fetch;
    uninstallDiagnostics(); installDiagnostics();
    await expect(window.fetch('/api/v1/x')).rejects.toThrow();
    expect(queueLength()).toBe(1);
  });
  it('templatePath drops ids and queries', () => {
    expect(templatePath('/sites/42/monitoring?a=1')).toBe('/sites/:id/monitoring');
    expect(templatePath('/api/v1/users/3f2b8c1e-1111-4222-8333-444455556666')).toBe('/api/v1/users/:id');
  });
});

describe('js_error', () => {
  it('dedupes by fingerprint and folds repeats into count', () => {
    for (let i = 0; i < 4; i++) recordJsError('TypeError', 'x is undefined', 'TypeError\n at a (http://l/a.js:1:1)');
    expect(queueLength()).toBe(1);
    window.dispatchEvent(new Event('pagehide'));
    const ev = sent[0].events[0];
    expect(ev).toMatchObject({ kind: 'js_error', name: 'TypeError', count: 4 });
  });
  it('redacts a planted token in the message and a query in a frame; clips frames', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.abcdefghijklmnopqrstuvwxyz012345';
    const stack = ['E', ...Array.from({ length: 9 }, (_, i) => `  at f${i} (http://l/app.js?access_token=SECRETVAL&x=1:1:1)`)].join('\n');
    recordJsError('Error', `failed Authorization: Bearer ${jwt} ${'z'.repeat(900)}`, stack);
    flush();
    const ev = sent[0].events[0] as { message: string; frames: string[] };
    const all = JSON.stringify(ev);
    expect(all).not.toContain(jwt);
    expect(all).not.toContain('SECRETVAL');
    expect(ev.message.length).toBeLessThanOrEqual(500);
    expect(ev.frames).toHaveLength(5);
  });
  it('window error and unhandledrejection feed the queue', () => {
    window.dispatchEvent(new ErrorEvent('error', { error: new RangeError('r1'), message: 'r1' }));
    const e = new Event('unhandledrejection') as Event & { reason: unknown };
    e.reason = new Error('rej');
    window.dispatchEvent(e);
    expect(queueLength()).toBe(2);
  });
});

describe('kill switch', () => {
  for (const v of ['false', '0']) {
    it(`NEXT_PUBLIC_BROWSER_TELEMETRY=${v} disables everything`, () => {
      stop();
      vi.stubEnv('NEXT_PUBLIC_BROWSER_TELEMETRY', v);
      stop = startBrowserTelemetry(() => token);
      enqueue(fe()); recordJsError('Error', 'x');
      expect(queueLength()).toBe(0);
      window.dispatchEvent(new Event('pagehide'));
      expect(sent).toHaveLength(0);
    });
  }
});

describe('logout hook', () => {
  it('drops queued events on token clear and never sends them under the next user', async () => {
    const { setAccessToken, getAccessToken, onTokenCleared } = await import('@/lib/api/client');
    stop();
    stop = startBrowserTelemetry(getAccessToken, onTokenCleared);
    setAccessToken('user-a');
    enqueue(fe(1));
    expect(queueLength()).toBe(1);
    setAccessToken(null); // logout
    expect(queueLength()).toBe(0);
    setAccessToken('user-b');
    flush();
    expect(sent).toHaveLength(0);
    setAccessToken(null);
  });
});
