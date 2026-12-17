import { describe, expect, it } from 'vitest';
import { fenceCode, isSensitiveKey, neutralizeText, redactString, redactValue, sanitizeUrl } from '@dt/shared';

const R = '[REDACTED]';

describe('isSensitiveKey (whole key tokens)', () => {
  it.each([
    'password', 'passwd', 'pwd', 'secret', 'token', 'accessToken', 'refreshToken', 'access_token', 'authorization', 'Authorization',
    'cookie', 'Set-Cookie', 'set_cookie', 'apiKey', 'api_key', 'x-api-key', 'X-API-KEY', 'jwt', 'otp', 'cardNumber', 'card_number', 'cvv',
    'apikey', 'accesstoken', 'refreshtoken', 'clientsecret', 'sessiontoken', 'privatekey', 'passphrase', 'passcode', 'bearer', 'newPassword', 'DB_PASSWORD', 'clientSecret', 'password1', 'privateKey', 'credentials',
  ])('%s is sensitive', (k) => expect(isSensitiveKey(k)).toBe(true));
  it.each([
    'sessionId', 'session_id', 'traceId', 'requestId', 'footprint', 'discard', 'cardinality', 'tokenizer', 'optional', 'organizationId', 'key', 'status', 'name', 'x-session-id',
  ])('%s is NOT sensitive', (k) => expect(isSensitiveKey(k)).toBe(false));
});

describe('redactString', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc_DEF-123';
  it.each([
    ['Bearer abc.def-ghi', `Bearer ${R}`],
    ['authorization: Bearer abc123xyz', `authorization: ${R}`],
    ['Cookie: sid=1; a=2', `Cookie: ${R}`],
    ['Set-Cookie: sid=1; HttpOnly', `Set-Cookie: ${R}`],
    [`got ${jwt} ok`, `got ${R} ok`],
    ['key sk-ant-api03-AbCdEf_123-xyz end', `key ${R} end`],
    ['ghp_abcdefghijklmnopqrstuvwxyz0123456789', R],
    ['github_pat_11ABCDEFG0abcdef_xyz', R],
    ['AKIAABCDEFGHIJKLMNOP', R],
    ['xoxb-123-abc-def', R],
    ['password=hunter2&x=1', `password=${R}&x=1`],
    ['{"password": "hunter2"}', `{"password": ${R}}`],
    ['access_token: abc', `access_token: ${R}`],
    ['mysql://root:s3cret@db:3306/x', `mysql://root:${R}@db:3306/x`],
    ['a'.repeat(32).replace(/a/g, 'f'), R],
    ['Zm9vYmFyQmF6MTIzNDU2Nzg5MEFiY2RlZmdoaWo', R],
  ])('%s', (input, out) => expect(redactString(input)).toBe(out));
  it('keeps ordinary text, uuids, ids and paths', () => {
    for (const s of ['Lỗi tải dữ liệu', 'req 3f2b8a52-1c1e-4f6a-9d0b-0a1b2c3d4e5f', 'sessionId=abc traceId=xyz', 'GET /api/v1/customers/12/sites 200', 'discard footprint cardinality']) expect(redactString(s)).toBe(s);
  });
  it('masks PII only when asked', () => {
    expect(redactString('a.b@example.com 0912 345 678')).toBe('a.b@example.com 0912 345 678');
    expect(redactString('a.b@example.com 0912 345 678', { pii: true })).toBe('a***@example.com ***5678');
  });
  it('is idempotent', () => {
    const s = `Bearer abc password=x ${'a'.repeat(40)} u@x.vn 0912345678`;
    const once = redactString(s, { pii: true });
    expect(redactString(once, { pii: true })).toBe(once);
  });
});

describe('redactValue', () => {
  it('redacts by key at any depth and keeps safe keys', () => {
    expect(redactValue({ a: { refreshToken: 'x', sessionId: 's1', list: [{ 'x-api-key': 'k', traceId: 't' }] }, n: 1, ok: null })).toEqual({
      a: { refreshToken: R, sessionId: 's1', list: [{ 'x-api-key': R, traceId: 't' }] }, n: 1, ok: null,
    });
  });
  it('handles circular, depth, size limits, errors, dates, bigint and odd values without throwing', () => {
    const c: Record<string, unknown> = { a: 1 }; c.self = c;
    expect(redactValue(c)).toEqual({ a: 1, self: '[Circular]' });
    const shared = { z: 1 };
    expect(redactValue({ x: shared, y: shared })).toEqual({ x: { z: 1 }, y: { z: 1 } });
    expect(JSON.stringify(redactValue({ a: { b: { c: { d: { e: { f: { g: 1 } } } } } } }))).toContain('[Truncated]');
    expect((redactValue('x'.repeat(5000)) as string).length).toBeLessThanOrEqual(2001);
    expect((redactValue(Array.from({ length: 300 }, (_, i) => i)) as unknown[]).length).toBe(201);
    expect(Object.keys(redactValue(Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`k${i}`, i]))) as object).length).toBe(101);
    const e = redactValue(new Error('bad password=hunter2')) as { message: string };
    expect(e.message).toBe(`bad password=${R}`);
    expect(redactValue({ d: new Date(0), b: 5n, f: () => 1 })).toEqual({ d: '1970-01-01T00:00:00.000Z', b: '5', f: '[Function]' });
    const evil = { get boom(): string { throw new Error('x'); }, ok: 1 };
    expect(() => redactValue(evil)).not.toThrow();
  });
  it('never throws on random input and is idempotent', () => {
    const rnd = [undefined, null, NaN, Symbol('s'), [[[]]], { a: [Symbol.iterator] }, Object.create(null), new Map(), 'Bearer x', { password: { nested: 1 } }];
    for (const v of rnd) {
      const once = redactValue(v);
      expect(redactValue(once)).toEqual(once);
    }
  });
});

describe('sanitizeUrl / neutralizeText', () => {
  it('drops hash and masks sensitive query values', () => {
    expect(sanitizeUrl('/a/b?x=1&access_token=abc&sessionId=s#frag')).toBe(`/a/b?x=1&access_token=${R}&sessionId=s`);
    expect(sanitizeUrl('https://u:p@h.vn/p?token=1')).toBe(`https://u:${R}@h.vn/p?token=${R}`);
  });
  it('neutralizes mentions, autolinks and html comments', () => {
    const out = neutralizeText('hi @bob see #12 <!-- x -->');
    expect(out).toBe('hi @​bob see #​12  x ');
  });
});

describe('review repairs', () => {
  it('S1 redacts mid-line Authorization/Cookie values', () => {
    expect(redactString('req failed; Authorization: Basic dXNlcjpwYXNz; next=1')).toBe(`req failed; Authorization: ${R}; next=1`);
    expect(redactString('hdr Cookie: sid=abc; a=b')).toBe(`hdr Cookie: ${R}`);
    expect(redactString('x Proxy-Authorization: Basic Zm9vOmJhcg==')).toBe(`x Proxy-Authorization: ${R}`);
  });
  it('S2 stays fast on adversarial 10k inputs', () => {
    const inputs = ['a'.repeat(10000), 'a-'.repeat(5000), `${'x'.repeat(9990)}=`, 'f'.repeat(9999) + 'g', 'a.'.repeat(5000) + '@x', '0'.repeat(10000), 'http://' + 'a'.repeat(9000)];
    for (const i of inputs) for (const pii of [false, true]) {
      const t = performance.now();
      redactString(i, { pii });
      expect(performance.now() - t).toBeLessThan(25);
    }
  });
  it('S3 glued keys and free text', () => {
    expect(redactString('apikey=abcd1234')).toBe(`apikey=${R}`);
    expect(redactValue({ apikey: 'a', passphrase: 'b', sessionId: 'ok' })).toEqual({ apikey: R, passphrase: R, sessionId: 'ok' });
  });
  it('S4 neutralizes images, html and backticks; fenceCode outgrows inner fences', () => {
    const out = neutralizeText('![x](https://evil/a.png) <img src=x> ```js');
    expect(out).not.toContain('![');
    expect(out).not.toContain('<img');
    expect(out).not.toContain('```');
    const f = fenceCode('a ```` b ``` c', 'ts');
    expect(f.startsWith('`````ts\n')).toBe(true);
    expect(f.endsWith('\n`````')).toBe(true);
    expect(fenceCode('x').startsWith('```\n')).toBe(true);
  });
  it('N1 keeps long stacks only under a larger maxString; N4 marks pre-cut', () => {
    expect((redactValue('x'.repeat(5000), { maxString: 8000 }) as string).length).toBe(5000);
    expect(redactString('y'.repeat(20000))).toContain('[truncated]');
  });
  it('N2 numeric token counters survive, string tokens do not', () => {
    expect(redactValue({ tokenCount: 5, maxTokens: 100, inputTokens: 1, outputTokens: 2, token: 'abc', password: 123456, otp: 123 })).toEqual({
      tokenCount: 5, maxTokens: 100, inputTokens: 1, outputTokens: 2, token: R, password: R, otp: R,
    });
  });
  it('B64 keeps URL paths', () => {
    const p = '/api/v1/organizations/12/customers/ImportExport2024Reports/ImportExport2024Reports';
    expect(redactString(p)).toBe(p);
  });
});

describe('OpenTelemetry id exemption (#390)', () => {
  const t = '0af7651916cd43dd8448eb211c80319c'; const s = 'b7ad6b7169203331';
  it('keeps exact-shape ids under traceId/otelTraceId/spanId', () => {
    expect(redactValue({ traceId: t, otelTraceId: t, spanId: s })).toEqual({ traceId: t, otelTraceId: t, spanId: s });
  });
  it('still masks the same hex under other keys and in free text', () => {
    expect(redactValue({ apiKey: t, token: t, note: t, other: s + s })).toEqual({ apiKey: R, token: R, note: R, other: R });
    expect(redactValue({ msg: `trace ${t}` })).toEqual({ msg: `trace ${R}` });
  });
  it('masks exempt keys holding wrong shapes', () => {
    expect(redactValue({ traceId: t + 'ab', spanId: t, otelTraceId: t.toUpperCase(), a: { traceId: 'zz'.repeat(16) } })).toEqual({ traceId: R, spanId: R, otelTraceId: R, a: { traceId: 'zz'.repeat(16) } });
  });
});
