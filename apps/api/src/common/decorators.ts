import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { RoleCode } from '@dt/shared';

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

export const PERMISSIONS_KEY = 'permissions';
export const RequirePermissions = (...p: string[]) => SetMetadata(PERMISSIONS_KEY, p);

export const CurrentUser = createParamDecorator((_d: unknown, ctx: ExecutionContext): AuthUser =>
  ctx.switchToHttp().getRequest().user);

/** Tenant of the verified JWT (the only legitimate source of organizationId). */
export const CurrentOrg = createParamDecorator((_d: unknown, ctx: ExecutionContext): string =>
  ctx.switchToHttp().getRequest().user.organizationId);
