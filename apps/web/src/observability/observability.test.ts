import { describe, expect, it } from 'vitest';
import { trace, SpanStatusCode, context } from '@opentelemetry/api';
import { ParentBasedSampler, TracerProvider, type ReadableSpan, type SpanProcessor } from '@opentelemetry/sdk-trace';
import { IGNORED, PROXIED, isUntracedSpan } from './filters';
import { warnOnExportFailure } from './bootstrap';
import { DropWarner } from './drop-warner';
import { VictoriaLogsSink } from './log-sink';
import { SanitizeSpans, untracedSampler } from './span-processors';

describe('matchers', () => {
  it('PROXIED matches /api only', () => {
    for (const u of ['/api/v1/x', '/api', '/api?x=1']) expect(PROXIED.test(u)).toBe(true);
    for (const u of ['/apix', '/', '/dashboard', '/x/api/v1']) expect(PROXIED.test(u)).toBe(false);
  });
  it('IGNORED covers static, public files, socket.io, anchored health; pages and api files are traced', () => {
    for (const u of ['/_next/static/c/a.js', '/_next/image?url=%2Fa.png', '/favicon.ico', '/logo.png', '/fonts/a.woff2', '/socket.io/?EIO=4', '/api/v1/health', '/api/v1/health/live?x=1']) expect(IGNORED(u)).toBe(true);
    for (const u of ['/dashboard', '/sites/12/monitoring?tab=a', '/dashboard?_rsc=abc', '/api/v1/files/9/download.pdf', '/api/v1/healthcheck-x', '/api/v1/sites']) expect(IGNORED(u)).toBe(false);
  });
  it('isUntracedSpan reads the span name and URL attributes', () => {
    expect(isUntracedSpan('GET /_next/static/x.js', undefined)).toBe(true);
    expect(isUntracedSpan('GET', { 'http.target': '/_next/image?url=1' })).toBe(true);
    expect(isUntracedSpan('GET /dashboard', { 'http.target': '/dashboard' })).toBe(false);
  });
});

function setup() {
  const done: ReadableSpan[] = [];
  const mem = { getFinishedSpans: () => done };
  // Capture on onEnd (what an exporter would receive), after SanitizeSpans ran in onEnding.
  const capture: SpanProcessor = { onStart() {}, onEnd: (s) => { done.push(s); }, forceFlush: async () => {}, shutdown: async () => {} };
  const provider = new TracerProvider({ sampler: new ParentBasedSampler({ root: untracedSampler, remoteParentSampled: untracedSampler }), spanProcessors: [new SanitizeSpans(), capture] });
  return { mem, tracer: provider.getTracer('t') };
}
const DIRTY = { 'http.url': 'http://h/api/v1/a?token=SECRET1', 'url.full': 'http://h/api/v1/a?code=SECRET2', 'http.target': '/api/v1/a?x=SECRET3', 'url.query': 'token=SECRET4', 'next.route': '/a?y=SECRET5', 'next.span_name': 'GET /a?z=SECRET6', 'http.client_ip': '10.1.2.3', 'client.address': '10.1.2.3', 'net.peer.ip': '10.1.2.3', 'network.peer.address': '10.1.2.3', 'http.user_agent': 'Mozilla UA', 'user_agent.original': 'Mozilla UA' };

describe('SanitizeSpans (every outcome)', () => {
  for (const outcome of ['success', 'upstream error (api down)', 'client abort'] as const) {
    it(`no query values and no IP/UA on ${outcome}`, async () => {
      const { mem, tracer } = setup();
      const span = tracer.startSpan('GET /api/v1/a?token=SECRET0', { attributes: DIRTY });
      if (outcome === 'upstream error (api down)') { span.recordException(new Error('ECONNREFUSED')); span.setStatus({ code: SpanStatusCode.ERROR }); }
      if (outcome === 'client abort') span.setAttribute('http.request.aborted', true);
      span.end();
      expect(mem.getFinishedSpans()[0].name).toBe('GET /api/v1/a');
      const out = JSON.stringify(mem.getFinishedSpans()[0].attributes);
      expect(out).not.toMatch(/SECRET|10\.1\.2\.3|Mozilla/);
      expect(out).toContain('token=[redacted]');
      expect(mem.getFinishedSpans()[0].attributes['url.query']).toBe('token=[redacted]');
    });
  }
  it('drops static-asset root spans but keeps page spans and their children', async () => {
    const { mem, tracer } = setup();
    tracer.startSpan('GET /_next/static/a.js', { attributes: { 'http.target': '/_next/static/a.js' } }).end();
    const page = tracer.startSpan('GET /dashboard', { attributes: { 'http.target': '/dashboard' } });
    tracer.startSpan('render route (app) /dashboard', undefined, trace.setSpan(context.active(), page)).end();
    page.end();
    expect(mem.getFinishedSpans().map((s) => s.name).sort()).toEqual(['GET /dashboard', 'render route (app) /dashboard']);
  });
});

describe('SanitizeSpans: events, status, array attributes', () => {
  it('leaves no SECRET in exception events, status message or string arrays', async () => {
    const { mem, tracer } = setup();
    const span = tracer.startSpan('GET /api/v1/x', { attributes: { 'http.urls': ['/api/v1/x?token=SECRET7', 'ok'] } });
    const err = new Error('connect ECONNREFUSED /api/v1/x?token=SECRET8');
    err.stack = 'Error: boom /api/v1/x?token=SECRET9\n    at f (file.js:1:1)';
    span.recordException(err);
    span.addEvent('custom', { note: 'GET /api/v1/x?token=SECRET10' });
    span.setStatus({ code: SpanStatusCode.ERROR, message: 'proxy failed /api/v1/x?token=SECRET11' });
    span.end();
    const s = mem.getFinishedSpans()[0];
    expect(JSON.stringify({ e: s.events, st: s.status, a: s.attributes })).not.toContain('SECRET');
    expect(JSON.stringify(s.events)).toContain('token=[redacted]');
    expect(s.attributes['http.urls']).toEqual(['/api/v1/x?token=[redacted]', 'ok']);
  });
});

describe('sampler with a sampled remote parent', () => {
  const remote = (tracer: ReturnType<typeof setup>['tracer'], name: string, target: string) => {
    const ctx = trace.setSpanContext(context.active(), { traceId: '0af7651916cd43dd8448eb211c80319c', spanId: 'b7ad6b7169203331', traceFlags: 1, isRemote: true });
    tracer.startSpan(name, { attributes: { 'http.target': target } }, ctx).end();
  };
  it('drops static/health under a sampled inbound traceparent but keeps /api and pages', () => {
    const { mem, tracer } = setup();
    remote(tracer, 'GET /_next/static/a.js', '/_next/static/a.js');
    remote(tracer, 'GET /api/v1/health', '/api/v1/health');
    remote(tracer, 'GET /api/v1/sites', '/api/v1/sites');
    remote(tracer, 'GET /dashboard', '/dashboard');
    expect(mem.getFinishedSpans().map((s) => s.name).sort()).toEqual(['GET /api/v1/sites', 'GET /dashboard']);
  });
});

describe('DropWarner', () => {
  it('writes at most one line per minute (injected clock), counting everything dropped since the last line', () => {
    let t = 1_000_000; const out: string[] = [];
    const w = new DropWarner((l) => out.push(l), () => t, 60_000);
    w.warn('otlp traces', 5); w.warn('victorialogs', 2); t += 30_000; w.warn('victorialogs', 1);
    expect(out).toEqual(['[observability] WARN telemetry dropped (otlp traces): 5 item(s) since last warning; backend unreachable or slow\n']);
    t += 31_000; w.warn('victorialogs');
    expect(out).toHaveLength(2);
    expect(out[1]).toContain('(victorialogs): 4 item(s)');
  });
  it('never throws when the writer fails', () => {
    expect(() => new DropWarner(() => { throw new Error('x'); }, () => 0).warn('a')).not.toThrow();
  });
  it('log sink and OTLP exporter report drops through it', async () => {
    const out: string[] = []; const w = new DropWarner((l) => out.push(l), () => 0);
    const sink = new VictoriaLogsSink({ url: 'http://v', timeoutMs: 50, queueMax: 16 }, async () => { throw new Error('down'); }, w);
    sink.push({ a: 1 }); await sink.flush();
    expect(out[0]).toContain('telemetry dropped (victorialogs): 1 item(s)');
    const w2Out: string[] = []; const w2 = new DropWarner((l) => w2Out.push(l), () => 0);
    const exp = warnOnExportFailure({ export: (_s: unknown[], cb: (r: { code: number }) => void) => cb({ code: 1 }), shutdown: async () => {} } as never, w2) as unknown as { export: (s: unknown[], cb: (r: { code: number }) => void) => void };
    let res = -1; exp.export([{}, {}], (r) => { res = r.code; });
    expect(res).toBe(1);
    expect(w2Out[0]).toContain('(otlp traces): 2 item(s)');
  });
});

describe('VictoriaLogsSink', () => {
  const base = { url: 'http://v', timeoutMs: 50, queueMax: 16 };
  it('caps the queue and drops the oldest', () => {
    const s = new VictoriaLogsSink(base, async () => ({ ok: true }));
    for (let i = 0; i < 40; i++) s.push({ i });
    expect(s.dropped).toBe(24);
  });
  it('drops the batch on failure, on non-2xx and on timeout, and never throws', async () => {
    const calls: string[] = [];
    const fail = new VictoriaLogsSink(base, async (_u, i) => { calls.push(String(i.body)); throw new Error('down'); });
    fail.push({ a: 1 }); await fail.flush();
    expect(fail.dropped).toBe(1);
    const bad = new VictoriaLogsSink(base, async () => ({ ok: false }));
    bad.push({ a: 1 }); await bad.flush(); expect(bad.dropped).toBe(1);
    const slow = new VictoriaLogsSink(base, (_u, i) => new Promise((_r, rej) => i.signal?.addEventListener('abort', () => rej(new Error('timeout')))));
    slow.push({ a: 1 }); await slow.flush(); expect(slow.dropped).toBe(1);
    expect(calls[0]).toContain('"a":1');
  });
});
