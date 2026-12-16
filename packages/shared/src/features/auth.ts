import type { RoleCode } from '../core/permissions';

/** Contract DTOs (docs/api-contract.md). IDs are decimal strings. */
export interface UserDto {
  id: string;
  organizationId: string;
  organizationCode: string;
  organizationName: string;
  email: string;
  fullName: string;
  role: RoleCode;
  permissions: string[];
}

/** `GET /auth/me`: the user plus the organization's "now" (ISO, UTC): `organizations.demo_now` when set, else real time. */
export interface MeDto extends UserDto { orgNow: string; /** `organizations.demo_now` (ISO, UTC), null for a real-time org: the web hides per-widget "mô phỏng" badges when set (R5). */ demoNow: string | null; /** `organizations.allow_real_connections`: a demo org may hold one locked real vendor connection (set by migration only). */ allowRealConnections: boolean }

export interface LoginRequest { organizationCode: string; email: string; password: string }
export interface SignupRequest { organizationName: string; organizationCode: string; fullName: string; email: string; password: string }
export interface AuthResponse { accessToken: string; expiresIn: number; user: UserDto }
export interface HealthDto { status: 'ok' | 'degraded'; db: 'up' | 'down'; redis: 'up' | 'down' }
