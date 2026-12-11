import { describe, expect, it } from 'vitest';
import { legacyRedirectTarget as t, normalizeHost } from './legacy-redirect';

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
