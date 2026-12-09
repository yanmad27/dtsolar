import { describe, expect, it } from 'vitest';
import { prepareSignup } from './signup';

const ok = { organizationName: ' Công ty A ', organizationCode: ' abc-1 ', fullName: 'Nguyễn A', email: ' A@B.VN ', password: 'matkhau123' };

describe('prepareSignup', () => {
  it('normalises code and email', () => {
    expect(prepareSignup(ok)).toEqual({ body: { ...ok, organizationName: 'Công ty A', organizationCode: 'ABC-1', email: 'a@b.vn' } });
  });
  it.each([
    [{ password: 'short' }, 'Mật khẩu'],
    [{ organizationCode: 'a b' }, 'Mã doanh nghiệp'],
    [{ password: 'ắ'.repeat(25) }, 'tối đa 72 byte'],
    [{ email: 'x' }, 'Email'],
    [{ organizationName: ' ' }, 'tên doanh nghiệp'],
  ])('rejects %j', (over, msg) => {
    const r = prepareSignup({ ...ok, ...over });
    expect('error' in r && r.error).toContain(msg);
  });
});
