import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { AuthResponse, UserDto } from '@dt/shared';
import { AuthOnly, CurrentUser, Public, type AuthUser } from '../common/decorators';
import { APP_ENV } from '../config/config.module';
import { readEnv, type AppEnv } from '../config/env';
import { UsersService } from '../users/users.service';
import { LoginDto, SignupDto } from './auth.dto';
import { AuthService } from './auth.service';

// Per-IP limit per minute on login/signup (env AUTH_THROTTLE_LIMIT, default 10).
const AUTH_LIMIT = () => readEnv().throttleLimit;
// Refresh needs a valid httpOnly cookie, so it gets its own, higher per-IP limit (env AUTH_REFRESH_THROTTLE_LIMIT,
// default 60) and a separate bucket: page reloads must not trip the login brute-force limit.
const REFRESH_LIMIT = () => readEnv().refreshThrottleLimit;
export const REFRESH_COOKIE = 'dt_refresh';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  private cookieOpts() {
    return { httpOnly: true, sameSite: 'lax' as const, secure: this.env.cookieSecure, path: '/api/v1/auth' };
  }

  @UseGuards(ThrottlerGuard) @Throttle({ default: { limit: AUTH_LIMIT, ttl: 60_000 } })
  @Public() @Post('login') @HttpCode(200)
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response): Promise<AuthResponse> {
    const r = await this.auth.login(dto.organizationCode, dto.email, dto.password);
    res.cookie(REFRESH_COOKIE, r.refreshToken, { ...this.cookieOpts(), maxAge: this.env.refreshTtlDays * 86_400_000 });
    return r.body;
  }

  @UseGuards(ThrottlerGuard) @Throttle({ default: { limit: AUTH_LIMIT, ttl: 60_000 } })
  @Public() @Post('signup') @HttpCode(201)
  async signup(@Body() dto: SignupDto, @Res({ passthrough: true }) res: Response): Promise<AuthResponse> {
    const r = await this.auth.signup(dto);
    res.cookie(REFRESH_COOKIE, r.refreshToken, { ...this.cookieOpts(), maxAge: this.env.refreshTtlDays * 86_400_000 });
    return r.body;
  }

  @UseGuards(ThrottlerGuard) @Throttle({ default: { limit: REFRESH_LIMIT, ttl: 60_000 } })
  @Public() @Post('refresh') @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<AuthResponse> {
    try {
      const r = await this.auth.refresh(req.cookies?.[REFRESH_COOKIE]);
      res.cookie(REFRESH_COOKIE, r.refreshToken, { ...this.cookieOpts(), maxAge: this.env.refreshTtlDays * 86_400_000 });
      return r.body;
    } catch (e) {
      // Only a rejected token ends the session; a 5xx must leave the cookie so the client can retry.
      if (e instanceof UnauthorizedException) res.clearCookie(REFRESH_COOKIE, this.cookieOpts());
      throw e;
    }
  }

  @Public() @Post('logout') @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(req.cookies?.[REFRESH_COOKIE]);
    res.clearCookie(REFRESH_COOKIE, this.cookieOpts());
  }

  @AuthOnly()
  @Get('me')
  me(@CurrentUser() u: AuthUser): Promise<UserDto> {
    return this.users.me(u);
  }
}
