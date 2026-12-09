import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { IS_PUBLIC, PERMISSIONS_KEY, type AuthUser } from './decorators';
import type { PermissionCode } from '@dt/shared';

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
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException('Chưa đăng nhập');
    try {
      const p = await this.jwt.verifyAsync<{ sub: string; org: string; orgCode: string; demo?: boolean; role: AuthUser['role']; perms: PermissionCode[] }>(token);
      req.user = { userId: p.sub, organizationId: p.org, organizationCode: p.orgCode, isDemo: p.demo === true, role: p.role, permissions: p.perms };
    } catch {
      throw new UnauthorizedException('Phiên đăng nhập không hợp lệ hoặc đã hết hạn');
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
    if (!req.user?.organizationId) throw new UnauthorizedException('Chưa đăng nhập');
    req.tenant = { organizationId: req.user.organizationId };
    return true;
  }
}

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    const need = this.reflector.getAllAndOverride<PermissionCode[]>(PERMISSIONS_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!need?.length) return true;
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!need.every((p) => req.user?.permissions?.includes(p))) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này');
    return true;
  }
}
