import type { RoleCode } from '@dt/shared';
import { isDecimalId } from '../core/validators';

/** Claims of an access JWT as signed by AuthService.issue (+ `exp` added by JwtService). */
export interface AccessTokenPayload {
  sub: string; org: string; orgCode?: string; demo?: boolean; exp: number; role: RoleCode; perms: string[];
}

/**
 * The ONE shape check for a verified access-token payload, shared by JwtAuthGuard (HTTP) and RealtimeGateway
 * (socket handshake). A validly signed JWT that is not an access token must never become `request.user`.
 * `orgCode` and `demo` are descriptive and optional (callers default them); everything tenant/permission-bearing is required.
 */
export function isAccessTokenPayload(p: unknown): p is AccessTokenPayload {
  if (typeof p !== 'object' || p === null) return false;
  const t = p as Record<string, unknown>;
  return isDecimalId(t.sub) && isDecimalId(t.org) && typeof t.role === 'string'
    && Array.isArray(t.perms) && t.perms.every((x) => typeof x === 'string')
    && typeof t.exp === 'number' && Number.isFinite(t.exp);
}
