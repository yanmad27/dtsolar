import 'reflect-metadata';
import { InternalServerErrorException, UnauthorizedException } from '@nestjs/common';
import { AuthController, REFRESH_COOKIE } from '../src/auth/auth.controller';

describe('POST /auth/refresh cookie handling on errors', () => {
  const mk = (err: Error) => {
    const auth = { refresh: jest.fn().mockRejectedValue(err) };
    const ctl = new AuthController(auth as never, {} as never, { cookieSecure: false, refreshTtlDays: 7 } as never);
    const res = { cookie: jest.fn(), clearCookie: jest.fn() };
    return { ctl, res };
  };

  it('clears the refresh cookie when the token is rejected (401)', async () => {
    const { ctl, res } = mk(new UnauthorizedException('x'));
    await expect(ctl.refresh({ cookies: { [REFRESH_COOKIE]: 't' } } as never, res as never)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(res.clearCookie).toHaveBeenCalledWith(REFRESH_COOKIE, expect.objectContaining({ path: '/api/v1/auth' }));
  });

  it('keeps the cookie on a non-401 error (e.g. 5xx) and rethrows it unchanged', async () => {
    const err = new InternalServerErrorException('boom');
    const { ctl, res } = mk(err);
    await expect(ctl.refresh({ cookies: { [REFRESH_COOKIE]: 't' } } as never, res as never)).rejects.toBe(err);
    expect(res.clearCookie).not.toHaveBeenCalled();
  });
});
