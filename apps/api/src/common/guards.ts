import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { AUTH_ONLY, IS_PUBLIC, PERMISSIONS_KEY, type AuthUser } from './decorators';
import { appError } from '../core/errors';

export interface AuthedRequest extends Request {
  user: AuthUser;
  tenant: { organizationId: string };
}

/** Verifies the bearer JWT and populates request.user. Skipped for @Public(). */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, @Inject(JwtService) private readonly jwt: JwtService) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw appError('UNAUTHENTICATED');
    try {
      const p = await this.jwt.verifyAsync<{ sub: string; org: string; orgCode: string; demo?: boolean; role: AuthUser['role']; perms: string[] }>(token);
      req.user = { userId: p.sub, organizationId: p.org, organizationCode: p.orgCode, isDemo: p.demo === true, role: p.role, permissions: p.perms };
    } catch {
      throw appError('SESSION_INVALID');
    }
    return true;
  }
}

/** The tenant comes ONLY from the verified JWT. */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!req.user?.organizationId) throw appError('UNAUTHENTICATED');
    req.tenant = { organizationId: req.user.organizationId };
    return true;
  }
}

/**
 * Default-deny: an HTTP route needs @Public(), @AuthOnly() or @RequirePermissions(...). Class- and handler-level
 * permissions are merged (ALL are required), so a handler can never weaken a stricter class-level requirement.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    if (ctx.getType() !== 'http') return true; // sockets authenticate in their own handshake
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    const need = this.reflector.getAllAndMerge<string[]>(PERMISSIONS_KEY, targets) ?? [];
    if (!need.length) {
      if (this.reflector.getAllAndOverride<boolean>(AUTH_ONLY, targets)) return true;
      throw appError('FORBIDDEN');
    }
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!need.every((p) => req.user?.permissions?.includes(p))) throw appError('FORBIDDEN');
    return true;
  }
}
