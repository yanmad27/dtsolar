import 'reflect-metadata';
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
