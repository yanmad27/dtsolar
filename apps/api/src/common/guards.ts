import { CanActivate, ExecutionContext, HttpException, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { WsException } from '@nestjs/websockets';
import type { Request } from 'express';
import type { Socket } from 'socket.io';
import { isAccessTokenPayload, type AccessTokenPayload } from './access-token';
import { AUTH_ONLY, IS_PUBLIC, PERMISSIONS_KEY, userOf, type AuthUser } from './decorators';
import { appError } from '../core/errors';
import { setContext } from '../core/request-context';

export interface AuthedRequest extends Request {
  user: AuthUser;
  tenant: { organizationId: string };
}

export interface Access { isPublic: boolean; authOnly: boolean; permissions: string[] }

/**
 * Effective access rule of a handler (HTTP route or socket message), fail-closed:
 * the handler is consulted first, then the class; the FIRST level that declares anything decides.
 * A level with @RequirePermissions/@AuthOnly is never public, even if it (or the class) also says @Public(),
 * so a class-level @Public() cannot open a handler that declares its own requirement (F1).
 * Permissions of class + handler are merged (all required).
 */
export function resolveAccess(reflector: Reflector, ctx: ExecutionContext): Access {
  let isPublic = false;
  for (const target of [ctx.getHandler(), ctx.getClass()]) {
    const restricts = reflector.get(PERMISSIONS_KEY, target) !== undefined || reflector.get(AUTH_ONLY, target) === true;
    if (restricts) break;
    if (reflector.get(IS_PUBLIC, target) === true) { isPublic = true; break; }
  }
  const targets = [ctx.getHandler(), ctx.getClass()];
  return {
    isPublic,
    authOnly: reflector.getAllAndOverride<boolean>(AUTH_ONLY, targets) === true,
    permissions: reflector.getAllAndMerge<string[]>(PERMISSIONS_KEY, targets) ?? [],
  };
}

/** Sockets cannot return an HTTP error: surface the same body as a WsException (filter emits it as `exception`). */
function guarded<T>(ctx: ExecutionContext, fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (ctx.getType() === 'ws' && e instanceof HttpException) {
      const r = e.getResponse();
      throw new WsException(typeof r === 'string' ? { statusCode: e.getStatus(), message: r } : r);
    }
    throw e;
  }
}

/**
 * Verifies the bearer JWT and populates request.user (HTTP). For socket messages the JWT was verified in the
 * handshake (RealtimeGateway): `socket.data.user` must exist and the token must not have expired since.
 * Skipped for @Public().
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, @Inject(JwtService) private readonly jwt: JwtService) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (resolveAccess(this.reflector, ctx).isPublic) return true;
    if (ctx.getType() === 'ws') return guarded(ctx, () => this.checkSocket(ctx));
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw appError('UNAUTHENTICATED');
    try {
      const p = await this.jwt.verifyAsync<AccessTokenPayload>(token);
      if (!isAccessTokenPayload(p)) throw new Error('not an access token');
      req.user = { userId: p.sub, organizationId: p.org, organizationCode: p.orgCode ?? '', isDemo: p.demo === true, role: p.role, permissions: p.perms };
    } catch {
      throw appError('SESSION_INVALID');
    }
    setContext({ organizationId: req.user.organizationId, userId: req.user.userId });
    return true;
  }

  private checkSocket(ctx: ExecutionContext): boolean {
    const socket = ctx.switchToWs().getClient<Socket>();
    const user = socket.data?.user as AuthUser | undefined;
    if (!user?.organizationId) throw appError('UNAUTHENTICATED');
    if (typeof socket.data.expMs === 'number' && socket.data.expMs <= Date.now()) {
      socket.disconnect(true); // a socket never outlives its access token
      throw appError('SESSION_INVALID');
    }
    setContext({ organizationId: user.organizationId, userId: user.userId });
    return true;
  }
}

/** The tenant comes ONLY from the verified JWT (request.user / socket.data.user). */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    if (resolveAccess(this.reflector, ctx).isPublic) return true;
    return guarded(ctx, () => {
      const user = userOf(ctx);
      if (!user?.organizationId) throw appError('UNAUTHENTICATED');
      if (ctx.getType() === 'ws') ctx.switchToWs().getClient<Socket>().data.tenant = { organizationId: user.organizationId };
      else ctx.switchToHttp().getRequest<AuthedRequest>().tenant = { organizationId: user.organizationId };
      return true;
    });
  }
}

/**
 * Default-deny: a route or socket message handler needs @Public(), @AuthOnly() or @RequirePermissions(...).
 * Class- and handler-level permissions are merged (ALL are required), so a handler can never weaken a stricter
 * class-level requirement.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    if (ctx.getType() !== 'http' && ctx.getType() !== 'ws') return true; // e.g. rpc: not used by this app
    const a = resolveAccess(this.reflector, ctx);
    if (a.isPublic) return true;
    return guarded(ctx, () => {
      if (!a.permissions.length) {
        if (a.authOnly) return true;
        throw appError('FORBIDDEN');
      }
      const user = userOf(ctx);
      if (!a.permissions.every((p) => user?.permissions?.includes(p))) throw appError('FORBIDDEN');
      return true;
    });
  }
}
