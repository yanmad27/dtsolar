// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_BYTES, MAX_EVENTS, pushEvent } from './buffer';
import { installDiagnostics, uninstallDiagnostics, isInstalled } from './capture';
import { clearDiagnostics, getDiagnosticsSnapshot, getSessionId, recordRoute } from './index';
import { HttpError, api } from '@/lib/api/client';

const realFetch = window.fetch;
let seen: { url: string; headers: Headers; body?: unknown }[] = [];
function mockFetch(res: () => Response) {
  window.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push({ url: String(input), headers: new Headers(init?.headers), body: init?.body });
    return res();
  }) as typeof fetch;
}

beforeEach(() => { seen = []; uninstallDiagnostics(); clearDiagnostics(); });
afterEach(() => { uninstallDiagnostics(); window.fetch = realFetch; vi.restoreAllMocks(); });

describe('traceparent', () => {
  const RE = /^00-(?!0{32})[0-9a-f]{32}-(?!0{16})[0-9a-f]{16}-01$/;
  it('is sent on every /api call (incl. refresh and FormData upload) and recorded as otelTraceId', async () => {
    mockFetch(() => new Response('{}', { status: 200 }));
    installDiagnostics();
    await window.fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'include' });
    await window.fetch('/api/v1/files', { method: 'POST', body: new FormData() });
    await window.fetch('/api/v1/x');
    const tps = seen.map((s) => s.headers.get('traceparent')!);
    tps.forEach((t) => expect(t).toMatch(RE));
    expect(new Set(tps).size).toBe(3);
    expect((getDiagnosticsSnapshot() as unknown as { otelTraceId: string }[]).every((e) => 'otelTraceId' in e)).toBe(true); // value is masked by shared redactValue (hex run), see otel-trace-event.test.ts
  });
  it('is not added to non-api urls and is recorded on failures', async () => {
    mockFetch(() => { throw new TypeError('boom'); });
    installDiagnostics();
    await expect(window.fetch('https://example.com/a')).rejects.toThrow();
    await expect(window.fetch('/api/v1/x')).rejects.toThrow();
    expect(seen[0].headers.get('traceparent')).toBeNull();
    expect(seen[1].headers.get('traceparent')).toMatch(RE);
  });
  it('through api client: refresh call carries traceparent', async () => {
    mockFetch(() => new Response('{}', { status: 401 }));
    installDiagnostics();
    await api('/auth/refresh', { method: 'POST' }).catch(() => undefined);
    expect(seen[0].headers.get('traceparent')).toMatch(RE);
  });
});

describe('otelTraceId in the support snapshot', () => {
  // Blocked on core PR #390 (narrow exemption in packages/shared/src/core/redact.ts for exact-length hex under traceId/otelTraceId/spanId):
  // today redactValue masks the 32-hex id. Rebase on #390, then turn this into `it`.
  it.todo('getDiagnosticsSnapshot() keeps the real otelTraceId (equals the traceparent trace id sent)');
});

describe('fetch wrapper', () => {
  it('adds ids, records status/ms/traceId and never bodies', async () => {
    mockFetch(() => new Response('{"secret":"resp-body"}', { status: 500, headers: { 'X-Request-Id': 'srv-echo-12345' } }));
    installDiagnostics();
    await window.fetch('/api/v1/sites?token=abc123', { method: 'POST', body: '{"password":"hunter2"}' });
    await window.fetch('/api/v1/sites');
    expect(seen[0].headers.get('X-Request-Id')).toMatch(/^[\w.:-]{8,64}$/);
    expect(seen[0].headers.get('X-Request-Id')).not.toBe(seen[1].headers.get('X-Request-Id'));
    expect(seen[0].headers.get('X-Session-Id')).toBe(getSessionId());
    const snap = getDiagnosticsSnapshot();
    const net = snap[0] as Extract<(typeof snap)[number], { type: 'net' }>;
    expect(net).toMatchObject({ type: 'net', method: 'POST', status: 500, traceId: 'srv-echo-12345' });
    expect(typeof net.ms).toBe('number');
    expect(net.path).toContain('[REDACTED]');
    const dump = JSON.stringify(snap);
    expect(dump).not.toContain('hunter2');
    expect(dump).not.toContain('resp-body');
  });

  it('client request id equals the id the server echoes', async () => {
    let sent = '';
    window.fetch = vi.fn(async (_i: RequestInfo | URL, init?: RequestInit) => {
      sent = new Headers(init?.headers).get('X-Request-Id')!;
      return new Response('{}', { status: 200, headers: { 'X-Request-Id': sent } });
    }) as typeof fetch;
    installDiagnostics();
    const res = await window.fetch('/api/v1/x');
    expect(res.headers.get('X-Request-Id')).toBe(sent);
    expect((getDiagnosticsSnapshot()[0] as { traceId: string }).traceId).toBe(sent);
  });

  it('records network failures and ignores non-api urls', async () => {
    mockFetch(() => { throw new TypeError('boom'); });
    installDiagnostics();
    await expect(window.fetch('/api/v1/x')).rejects.toThrow();
    await expect(window.fetch('https://example.com/a')).rejects.toThrow();
    const snap = getDiagnosticsSnapshot();
    expect(snap).toHaveLength(1);
    expect(snap[0]).toMatchObject({ type: 'net', status: 0, error: 'TypeError' });
    expect(seen[1].headers.get('X-Request-Id')).toBeNull();
  });

  it('double install does not double wrap', async () => {
    mockFetch(() => new Response('{}'));
    installDiagnostics();
    const w = window.fetch;
    installDiagnostics();
    expect(window.fetch).toBe(w);
    await window.fetch('/api/v1/x');
    expect(getDiagnosticsSnapshot()).toHaveLength(1);
    expect(isInstalled()).toBe(true);
  });
});

describe('HttpError.traceId', () => {
  it('prefers body traceId, falls back to response header', async () => {
    mockFetch(() => new Response('{"statusCode":400,"message":"bad","traceId":"body-trace-1"}', { status: 400, headers: { 'X-Request-Id': 'hdr-trace-1' } }));
    installDiagnostics();
    const e1 = await api('/x').catch((e) => e as HttpError);
    expect(e1).toBeInstanceOf(HttpError);
    expect((e1 as HttpError).traceId).toBe('body-trace-1');
    mockFetch(() => new Response('{"message":"bad"}', { status: 400, headers: { 'X-Request-Id': 'hdr-trace-2' } }));
    const e2 = await api('/x').catch((e) => e as HttpError);
    expect((e2 as HttpError).traceId).toBe('hdr-trace-2');
  });
});

describe('ring buffer', () => {
  it('caps events and bytes', () => {
    for (let i = 0; i < MAX_EVENTS + 50; i++) pushEvent({ t: i, type: 'route', path: `/p${i}` });
    const s = getDiagnosticsSnapshot();
    expect(s).toHaveLength(MAX_EVENTS);
    expect((s[0] as { path: string }).path).toBe('/p50');
    clearDiagnostics();
    for (let i = 0; i < 100; i++) pushEvent({ t: i, type: 'console', level: 'error', msg: 'x'.repeat(5000) });
    expect(JSON.stringify(getDiagnosticsSnapshot()).length).toBeLessThanOrEqual(MAX_BYTES + 10);
  });
});

describe('capture', () => {
  it('captures console, window errors, rejections, routes', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    installDiagnostics();
    console.error('bad thing', 'Authorization: Bearer abcdefghijklmnop');
    console.warn('careful');
    window.dispatchEvent(new ErrorEvent('error', { message: 'kaboom', error: new Error('kaboom') }));
    const rej = new Event('unhandledrejection') as Event & { reason?: unknown };
    rej.reason = new Error('nope');
    window.dispatchEvent(rej);
    recordRoute('/customers?access_token=zzz');
    const s = getDiagnosticsSnapshot();
    expect(s.map((e) => e.type)).toEqual(['console', 'console', 'error', 'rejection', 'route']);
    expect(JSON.stringify(s)).not.toContain('abcdefghijklmnop');
    expect(JSON.stringify(s)).not.toContain('zzz');
  });

  it('records click descriptors and aggregated mouse, never input values', () => {
    document.body.innerHTML = '<button data-testid="save">Lưu thay đổi</button><input id="pw" type="password"><input id="tx" type="text"><input id="cc" autocomplete="cc-number">';
    (document.getElementById('pw') as HTMLInputElement).value = 'hunter2-secret';
    (document.getElementById('tx') as HTMLInputElement).value = 'my-private-text';
    installDiagnostics();
    for (const sel of ['button', '#pw', '#tx', '#cc']) document.querySelector(sel)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    for (let i = 0; i < 50; i++) document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 105 + i, clientY: 47 }));
    const s = getDiagnosticsSnapshot();
    const clicks = s.filter((e) => e.type === 'click') as { target: string }[];
    expect(clicks.map((c) => c.target)).toEqual(['button testid=save "Lưu thay đổi"', '[input]']);
    const mouse = s.filter((e) => e.type === 'mouse');
    expect(mouse).toHaveLength(1);
    expect(mouse[0]).toMatchObject({ moves: 50, y: 40 });
    const dump = JSON.stringify(s);
    expect(dump).not.toContain('hunter2');
    expect(dump).not.toContain('my-private-text');
  });

  it('logout clears the buffer', () => {
    pushEvent({ t: 1, type: 'route', path: '/a' });
    expect(getDiagnosticsSnapshot()).toHaveLength(1);
    clearDiagnostics();
    expect(getDiagnosticsSnapshot()).toHaveLength(0);
  });
});

describe('privacy (review fixes)', () => {
  it('role=textbox / contenteditable are fields; email in link label is masked', () => {
    document.body.innerHTML = '<div id="a" role="textbox">typed-secret-text</div><div id="b" contenteditable="plaintext-only">more-secret</div><a id="c" href="#">jane.doe@example.com</a>';
    installDiagnostics();
    for (const id of ['a', 'b', 'c']) document.getElementById(id)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const dump = JSON.stringify(getDiagnosticsSnapshot());
    expect(dump).not.toContain('typed-secret');
    expect(dump).not.toContain('more-secret');
    expect(dump).not.toContain('jane.doe');
    expect(dump.match(/\[input\]/g)).toHaveLength(2);
  });

  it('counts UTF-8 bytes and truncates huge console args', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    installDiagnostics();
    console.error({ a: 'x'.repeat(100000), list: Array.from({ length: 5000 }, (_, i) => i) });
    const m = getDiagnosticsSnapshot()[0] as { msg: string };
    expect(m.msg.length).toBeLessThanOrEqual(500);
    clearDiagnostics();
    for (let i = 0; i < 100; i++) pushEvent({ t: i, type: 'console', level: 'error', msg: 'ệ'.repeat(1500) });
    expect(new TextEncoder().encode(JSON.stringify(getDiagnosticsSnapshot())).length).toBeLessThanOrEqual(MAX_BYTES + 400);
  });
});
