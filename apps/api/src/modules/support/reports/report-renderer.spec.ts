import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import type { ClientEvent, LogEntryDto } from '@dt/shared';
import { sanitizeClientEvents } from './support-reports.dto';
import { rateLimitRetryAt } from './github.client';
import { chunkLines, COMMENT_MAX, COMMENTS_MAX, ISSUE_BODY_MAX, markerOf, renderIssue, type RenderInput } from './report-renderer';

const row = (i: number, message = `line ${i}`): LogEntryDto => ({
  id: String(i), ts: new Date(1_700_000_000_000 + i * 1000).toISOString(), level: 'error', source: 'api', context: null, message, traceId: `trace-${i}`,
  sessionId: null, userId: null, method: 'GET', path: '/x', status: 500, durationMs: 1, jobName: null, stack: null, fields: null,
});
const input = (o: Partial<RenderInput> = {}): RenderInput => ({
  reportId: '7', nonce: 'abcdef0123456789', title: 't', description: 'Nút lưu không hoạt động', route: '/customers', userAgent: 'UA', viewport: '1x1', sessionId: 'sess-abcdefgh',
  traceId: 'req-abcdefgh', createdAt: new Date(0), orgCode: 'DTSOLAR', orgId: '1', userId: '3', appVersion: '1', summary: null, serverTrace: [], clientEvents: [], ...o,
});

describe('renderIssue', () => {
  it('renders titles as plain text without Markdown backslashes', () => {
    expect(renderIssue(input({ title: '[V1 kiểm thử] lỗi' })).title).toBe('[App] [V1 kiểm thử] lỗi');
    const pre = renderIssue(input({ summary: { title: '\\[V1 kiểm thử\\] lỗi', steps: [], expected: 'e', actual: 'a', suspectedArea: 's', severity: 'thap', source: 'ai' } }));
    expect(pre.title).toBe('[App] [V1 kiểm thử] lỗi');
  });
  it('keeps poisoned titles safe', () => {
    const tok = 'ghp_' + 'a'.repeat(36);
    const r = renderIssue(input({ title: `@user #12 <!--x--> \`code\`\nline2 ${tok}`, secrets: [tok] }));
    expect(r.title).not.toMatch(/\\/);
    expect(r.title).not.toMatch(/@(?!\u200b)|#(?=\d)|<!--|\n/);
    expect(r.title).not.toContain(tok);
    expect(r.title.length).toBeLessThanOrEqual(120);
  });
  it('ends with the only marker and keeps the body within budget', () => {
    const r = renderIssue(input({ serverTrace: Array.from({ length: 50 }, (_, i) => row(i)), clientEvents: Array.from({ length: 300 }, (_, i): ClientEvent => ({ t: i, type: 'click', target: 'b'.repeat(300) })) }));
    expect(r.body.length).toBeLessThanOrEqual(ISSUE_BODY_MAX);
    expect(r.body.endsWith(markerOf('7', 'abcdef0123456789'))).toBe(true);
    expect(r.body.match(/<!--/g)).toHaveLength(1);
    expect(r.title.length).toBeLessThanOrEqual(120);
  });
  it('splits comments at line boundaries, ≤ 12 comments of ≤ 60 000 chars, oldest lines cut with a note', () => {
    const r = renderIssue(input({ serverTrace: Array.from({ length: 2000 }, (_, i) => row(i, `m${i} ${'z'.repeat(380)}`)) }));
    expect(r.comments.length).toBeLessThanOrEqual(COMMENTS_MAX);
    expect(r.comments.every((c) => c.length <= COMMENT_MAX)).toBe(true);
    expect(r.comments[0]).toContain('Đã cắt');
    expect(r.comments.join('\n')).toContain('m1999 ');
    expect(r.comments.join('\n')).not.toContain('m0 z');
  });
  it('never emits the secret values it was given', () => {
    const secret = 'sekrit-value-123456';
    const r = renderIssue(input({ description: `x ${secret}`, secrets: [secret], serverTrace: [row(1, `boom ${secret}`)] }));
    expect(`${r.title}${r.body}${r.comments.join('')}`).not.toContain(secret);
  });
});

describe('chunkLines', () => {
  it('keeps the newest lines when over budget', () => {
    const lines = Array.from({ length: 100 }, (_, i) => `${i}`.padEnd(1000, 'a'));
    const { chunks, cut } = chunkLines(lines, 1);
    expect(chunks).toHaveLength(1);
    expect(cut).toBeGreaterThan(0);
    expect(chunks[0].endsWith('99'.padEnd(1000, 'a'))).toBe(true);
  });
});

describe('rateLimitRetryAt', () => {
  const h = (o: Record<string, string>) => ({ get: (n: string) => o[n] ?? null });
  it('prefers retry-after, falls back to x-ratelimit-reset', () => {
    expect(rateLimitRetryAt(h({ 'retry-after': '60' }), 1000)?.getTime()).toBe(61_000);
    expect(rateLimitRetryAt(h({ 'x-ratelimit-reset': '2000' }))?.getTime()).toBe(2_000_000);
    expect(rateLimitRetryAt(h({}))).toBeUndefined();
  });
});

describe('sanitizeClientEvents', () => {
  it('whitelists types, rebuilds from known fields and redacts', () => {
    const out = sanitizeClientEvents([
      { t: 1, type: 'console', level: 'error', msg: 'password=abc Bearer abc.def', evil: 'x' },
      { t: 2, type: 'net', method: 'GET', path: '/a?token=zzz&b=1', status: 500, ms: 2, traceId: 'bad id!' },
      { t: 3, type: 'unknown' }, null, 'str',
    ]);
    expect(out).toHaveLength(2);
    expect(JSON.stringify(out)).not.toMatch(/evil|zzz|abc\.def/);
    expect((out[1] as { traceId?: string }).traceId).toBeUndefined();
  });
});

describe('OTel trace ids and lookup block (#394)', () => {
  const H = (c: string) => c.repeat(32);
  const srv = (i: number, otel: string | null, o: Partial<LogEntryDto> = {}): LogEntryDto => ({ ...row(i), traceId: `req-${i}-abcd`, otelTraceId: otel, ...o });
  const full = () => input({
    otelTraceId: H('a'), createdAt: new Date('2026-01-02T03:04:05Z'),
    serverTrace: [srv(1, H('b'), { level: 'log', status: 200 }), srv(2, H('c')), srv(3, H('c')), srv(4, null)],
    clientEvents: [{ t: 1, type: 'net', method: 'GET', path: '/x', status: 502, ms: 3, traceId: 'req-9-abcd', otelTraceId: H('d') }, { t: 2, type: 'net', method: 'GET', path: '/y', status: 200, ms: 3, otelTraceId: H('e') }],
  });

  it('shows request ids, report trace, de-duplicated related traces (failed first) and the queries', () => {
    const b = renderIssue(full()).body;
    expect(b).toContain(`| Mã theo dõi |`);
    expect(b).toContain(`| OTel trace (báo cáo) | \`${H('a')}\` |`);
    const rel = b.match(/\| OTel trace \(yêu cầu liên quan\) \| (.*) \|/)![1];
    expect(rel).toBe([H('c'), H('b')].map((x) => `\`${x}\``).join(' '));
    expect(b.match(/\| OTel trace \(trình duyệt, chưa xác minh\) \| (.*) \|/)![1]).toBe([H('d'), H('e')].map((x) => `\`${x}\``).join(' '));
    expect(b).toContain(`# Từ trình duyệt (chưa xác minh)\ntraceId:in("${H('d')}","${H('e')}")`);
    expect(b).toContain('request.id:"req-2-abcd"');
    expect(b).toContain(`traceId:in("${H('a')}","${H('c')}","${H('b')}")`);
    expect(b).toContain(`{service="dtsolar-api"} traceId:${H('a')}`);
    expect(b).toMatch(/\?start=\d{16}&end=\d{16}/);
    expect(b).toContain(`# VictoriaTraces (Jaeger API)\n/select/jaeger/api/traces/${H('a')}`);
    expect(b.match(/\/select\/jaeger\/api\/traces\//g)).toHaveLength(3);
    expect(b).not.toMatch(/victoria-|:9428|:10428|ssh |localhost|127\.0\.0\.1/i);
    if (process.env.DUMP_ISSUE) writeFileSync(process.env.DUMP_ISSUE, `# ${renderIssue(full()).title}\n\n${b}\n`);
  });

  it('time window: oldest server line −1h .. report +10m, clamped to report −6h', () => {
    const b = renderIssue(full()).body;
    const m = b.match(/start=(\d+)&end=(\d+)/)!;
    expect(Number(m[2]) / 1000).toBe(Date.parse('2026-01-02T03:04:05Z') + 600_000);
    expect(Number(m[1]) / 1000).toBe(Date.parse('2026-01-02T03:04:05Z') - 6 * 3_600_000); // row() ts are 2023: clamped to 6h
  });

  it('puts client-only Jaeger paths under their own heading, same total of 3, server first', () => {
    const b = renderIssue(input({
      otelTraceId: H('a'), createdAt: new Date('2026-01-02T03:04:05Z'),
      serverTrace: [srv(1, H('b'))],
      clientEvents: [H('d'), H('e'), H('f')].map((o): ClientEvent => ({ t: 1, type: 'net', method: 'GET', path: '/', status: 500, ms: 1, otelTraceId: o })),
    })).body;
    expect(b).toContain(`# VictoriaTraces (Jaeger API)\n/select/jaeger/api/traces/${H('a')}?`);
    expect(b).toContain(`# VictoriaTraces — từ trình duyệt (chưa xác minh)\n/select/jaeger/api/traces/${H('d')}?`);
    expect(b.match(/\/select\/jaeger\/api\/traces\//g)).toHaveLength(3);
    expect(b).not.toContain(`/select/jaeger/api/traces/${H('f')}`);
  });

  it('a client id that the server also saw is listed as server-derived only', () => {
    const b = renderIssue(input({ serverTrace: [srv(1, H('b'))], clientEvents: [{ t: 1, type: 'net', method: 'GET', path: '/', status: 500, ms: 1, otelTraceId: H('b') }] })).body;
    expect(b).toContain(`| OTel trace (yêu cầu liên quan) | \`${H('b')}\` |`);
    expect(b).toContain('| OTel trace (trình duyệt, chưa xác minh) |  |');
    expect(b).not.toContain('# Từ trình duyệt');
  });

  it('keeps server ids first under the cap and the window start within 6h of the report', () => {
    const many = Array.from({ length: 12 }, (_, i) => srv(i, i.toString(16).padStart(32, '2')));
    const cli = Array.from({ length: 5 }, (_, i): ClientEvent => ({ t: 1, type: 'net', method: 'GET', path: '/', status: 500, ms: 1, otelTraceId: i.toString(16).padStart(32, '3') }));
    const b = renderIssue(input({ serverTrace: many, clientEvents: cli, createdAt: new Date('2026-01-02T03:04:05Z') })).body;
    expect(b.match(/\| OTel trace \(yêu cầu liên quan\) \| (.*) \|/)![1].split(' ')).toHaveLength(10);
    expect(b).toContain('| OTel trace (trình duyệt, chưa xác minh) |  |');
    const start = Number(b.match(/start=(\d+)/)![1]) / 1000;
    expect(start).toBe(Date.parse('2026-01-02T03:04:05Z') - 6 * 3_600_000);
  });

  it('does not throw on an invalid report time and omits the window and trace URLs', () => {
    const r = renderIssue(input({ createdAt: new Date(NaN), otelTraceId: H('a'), serverTrace: [srv(1, H('b'))] }));
    expect(r.body).toContain('request.id:"req-1-abcd"');
    expect(r.body).not.toMatch(/Cửa sổ thời gian|jaeger/);
  });

  it('caps the related list at 10', () => {
    const many = Array.from({ length: 30 }, (_, i) => srv(i, i.toString(16).padStart(32, '1')));
    const rel = renderIssue(input({ serverTrace: many })).body.match(/\| OTel trace \(yêu cầu liên quan\) \| (.*) \|/)![1];
    expect(rel.split(' ')).toHaveLength(10);
  });

  it('renders old rows (no otel ids) without OTel lines and still queries request ids', () => {
    const b = renderIssue(input({ serverTrace: [row(1)] })).body;
    expect(b).not.toMatch(/traceId:|jaeger/);
    expect(b).toContain('request.id:"trace-1"');
    expect(b).toContain('| OTel trace (báo cáo) |  |');
    expect(renderIssue(input()).body).toContain('request.id:"req-abcdefgh"');
  });

  it('omits the lookup block when there are no ids at all', () => {
    expect(renderIssue(input({ traceId: '', serverTrace: [] })).body).not.toContain('## Tra cứu');
  });

  it('rejects malicious ids from every source', () => {
    const bad = ['A'.repeat(32), '0'.repeat(32), 'f'.repeat(31), 'f'.repeat(33), `${'f'.repeat(31)}"`, 'f'.repeat(30) + '`\n', '"} OR *'];
    const b = renderIssue(input({
      otelTraceId: bad[0], traceId: 'req"bad id\nx',
      serverTrace: bad.map((x, i) => srv(i, x, { traceId: `r"${i}` })),
      clientEvents: bad.map((x): ClientEvent => ({ t: 1, type: 'net', method: 'GET', path: '/', status: 500, ms: 1, otelTraceId: x })),
    })).body;
    expect(b).not.toContain('jaeger');
    expect(b).not.toMatch(/traceId:/);
    expect(b).not.toContain('request.id:');
    for (const x of bad) expect(b).not.toContain(x);
  });

  it('sanitizeClientEvents drops invalid otelTraceId and keeps a valid one', () => {
    const ev = sanitizeClientEvents(['a'.repeat(32), 'A'.repeat(32), '0'.repeat(32), '"x'].map((o) => ({ t: 1, type: 'net', method: 'GET', path: '/', status: 1, ms: 1, otelTraceId: o })));
    expect(ev.map((e) => (e.type === 'net' ? e.otelTraceId : 'n'))).toEqual(['a'.repeat(32), undefined, undefined, undefined]);
  });
});
