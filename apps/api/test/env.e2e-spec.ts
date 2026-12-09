import { readEnv } from '../src/config/env';

const base = { JWT_SECRET: 'x'.repeat(40), DB_NAME: 'a', DB_USER: 'b', DB_PASSWORD: 'c' };
describe('readEnv', () => {
  it.each(['abc', '0', '-1', '1.5', 'NaN'])('rejects AUTH_THROTTLE_LIMIT=%s', (v) => {
    expect(() => readEnv({ ...base, AUTH_THROTTLE_LIMIT: v })).toThrow(/AUTH_THROTTLE_LIMIT/);
  });
  it('accepts a positive integer and defaults to 10', () => {
    expect(readEnv({ ...base, AUTH_THROTTLE_LIMIT: '25' }).throttleLimit).toBe(25);
    expect(readEnv(base).throttleLimit).toBe(10);
  });
});
