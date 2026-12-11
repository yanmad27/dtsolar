import { describe, expect, it } from 'vitest';
import { config } from '../middleware';
import { legacyRedirect, normalizeHost, pickHost } from './legacy-redirect';

const t = (...a: Parameters<typeof legacyRedirect>) => legacyRedirect(...a)?.location ?? null;

const H = 'old.example,Other.example';
const O = 'https://new.example';

describe('legacyRedirectTarget', () => {
  it('redirects on exact match', () => expect(t('old.example', H, O, '/a', '')).toBe('https://new.example/a'));
  it('is case-insensitive and matches any listed host', () => expect(t('OTHER.example', H, O, '/', '')).toBe('https://new.example/'));
  it('strips the port', () => expect(t('old.example:3000', H, O, '/a', '')).toBe('https://new.example/a'));
  it('uses the first value of a forwarded list', () => expect(t('old.example, proxy.internal', H, O, '/a', '')).toBe('https://new.example/a'));
  it('passes through on no match', () => expect(t('new.example', H, O, '/a', '')).toBeNull());
  it('does not match subdomains or suffixes', () => {
    expect(t('x.old.example', H, O, '/', '')).toBeNull();
    expect(t('old.example.evil', H, O, '/', '')).toBeNull();
  });
  it('keeps path and query', () => expect(t('old.example', H, O, '/foo/bar', '?x=1&y=2')).toBe('https://new.example/foo/bar?x=1&y=2'));
  it('keeps the trailing slash', () => expect(t('old.example', H, O, '/socket.io/', '?EIO=4')).toBe('https://new.example/socket.io/?EIO=4'));
  it('is disabled unless both env values are set', () => {
    expect(t('old.example', '', O, '/', '')).toBeNull();
    expect(t('old.example', H, '', '/', '')).toBeNull();
    expect(t('old.example', undefined, undefined, '/', '')).toBeNull();
  });
  it('handles a missing host', () => expect(t(null, H, O, '/', '')).toBeNull());
});

describe('normalizeHost', () => {
  it('keeps bracketed IPv6', () => expect(normalizeHost('[::1]:3000')).toBe('[::1]'));
});

describe('methods', () => {
  it('301 for GET/HEAD, 308 otherwise', () => {
    expect(legacyRedirect('old.example', H, O, '/a', '', 'GET')?.status).toBe(301);
    expect(legacyRedirect('old.example', H, O, '/a', '', 'head')?.status).toBe(301);
    expect(legacyRedirect('old.example', H, O, '/a', '', 'POST')?.status).toBe(308);
    expect(legacyRedirect('old.example', H, O, '/a', '', 'DELETE')?.status).toBe(308);
  });
});

describe('loop guard', () => {
  it('no redirect when canonical host is the request host', () => expect(t('old.example', H, 'https://old.example', '/', '')).toBeNull());
  it('no redirect when canonical host is itself legacy (port ignored)', () => expect(t('old.example', H, 'https://other.example:8443', '/', '')).toBeNull());
  it('invalid canonical origin disables it', () => expect(t('old.example', H, 'not a url', '/', '')).toBeNull());
});

describe('host header', () => {
  it('empty x-forwarded-host falls back to host', () => {
    expect(pickHost('', 'old.example')).toBe('old.example');
    expect(pickHost('  ', 'old.example')).toBe('old.example');
    expect(pickHost('fwd.example', 'old.example')).toBe('fwd.example');
    expect(pickHost(null, 'old.example')).toBe('old.example');
  });
  it('malformed host is no match', () => {
    expect(normalizeHost('[::1')).toBe('');
    expect(t('[old.example', H, O, '/', '')).toBeNull();
  });
});

describe('open redirect', () => {
  it('//evil.com path stays on the canonical host', () => {
    const loc = t('old.example', H, O, '//evil.com/x', '')!;
    expect(new URL(loc).host).toBe('new.example');
  });
});

describe('matcher', () => {
  const re = new RegExp('^' + config.matcher[0].replace(/^\/\(/, '/(') + '$');
  it('excludes api, socket.io and static assets', () => {
    for (const p of ['/api/v1/health', '/api', '/socket.io/', '/_next/static/a.js', '/_next/image', '/favicon.ico']) expect(re.test(p)).toBe(false);
  });
  it('matches pages', () => {
    for (const p of ['/', '/login', '/apiary', '/socket.iox', '/sites/1/monitoring']) expect(re.test(p)).toBe(true);
  });
});
