import { isAccessTokenPayload } from './access-token';

const good = { sub: '12', org: '3', orgCode: 'DTSOLAR', demo: false, role: 'admin', perms: ['a:b'], exp: 1_900_000_000 };

describe('isAccessTokenPayload', () => {
  it('accepts what AuthService.issue signs (and omitted orgCode/demo)', () => {
    expect(isAccessTokenPayload(good)).toBe(true);
    expect(isAccessTokenPayload({ ...good, orgCode: undefined, demo: undefined })).toBe(true);
    expect(isAccessTokenPayload({ ...good, perms: [] })).toBe(true);
  });
  it.each(['sub', 'org', 'role', 'perms', 'exp'])('rejects a missing %s', (k) => {
    expect(isAccessTokenPayload({ ...good, [k]: undefined })).toBe(false);
  });
  it.each([
    ['sub', 12], ['sub', null], ['org', 3], ['role', 1], ['perms', 'a:b'], ['perms', [1]], ['perms', {}], ['exp', '1900000000'], ['exp', NaN],
  ])('rejects %s = %p', (k, v) => {
    expect(isAccessTokenPayload({ ...good, [k]: v })).toBe(false);
  });
  it.each(['abc', '', '-1', '1.5', ' 1', '1e3', '0x1', '1'.repeat(21)])('rejects non-decimal / out-of-range id %p', (id) => {
    expect(isAccessTokenPayload({ ...good, sub: id })).toBe(false);
    expect(isAccessTokenPayload({ ...good, org: id })).toBe(false);
  });
  it.each([null, undefined, 'x', 5, []])('rejects non-object %p', (v) => {
    expect(isAccessTokenPayload(v)).toBe(false);
  });
});
