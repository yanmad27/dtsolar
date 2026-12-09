import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import { allPermissions, type RoleCode } from '@dt/shared';

export interface AuthUser {
  userId: string;
  organizationId: string;
  organizationCode: string;
  /** Org flagged is_demo (seeded demo tenant) — from the verified JWT. */
  isDemo: boolean;
  role: RoleCode;
  permissions: string[];
}

export const IS_PUBLIC = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Explicitly allow any authenticated user (no permission needed). Without it, a route lacking @RequirePermissions is denied. */
export const AUTH_ONLY = 'authOnly';
export const AuthOnly = () => SetMetadata(AUTH_ONLY, true);

export const PERMISSIONS_KEY = 'permissions';
/**
 * Fails fast (at decoration/boot): no args would silently leave the route open (use @Public for that),
 * and unknown codes would make the route unreachable or mistyped.
 */
export const RequirePermissions = (...p: string[]) => {
  if (!p.length) throw new Error('@RequirePermissions() needs at least one permission code (use @Public() for open routes)');
  const known = new Set(allPermissions());
  const bad = p.filter((c) => !known.has(c));
  if (bad.length) throw new Error(`@RequirePermissions: unregistered permission code(s): ${bad.join(', ')}`);
  return SetMetadata(PERMISSIONS_KEY, p);
};

/** HTTP: `request.user`; socket message: `socket.data.user` (both set only from a verified JWT). */
export const userOf = (ctx: ExecutionContext): AuthUser =>
  ctx.getType() === 'ws' ? ctx.switchToWs().getClient().data.user : ctx.switchToHttp().getRequest().user;

export const CurrentUser = createParamDecorator((_d: unknown, ctx: ExecutionContext): AuthUser => userOf(ctx));

/** Tenant of the verified JWT (the only legitimate source of organizationId). */
export const CurrentOrg = createParamDecorator((_d: unknown, ctx: ExecutionContext): string => userOf(ctx).organizationId);
