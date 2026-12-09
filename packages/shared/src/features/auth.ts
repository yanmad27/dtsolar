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

export interface LoginRequest { organizationCode: string; email: string; password: string }
export interface SignupRequest { organizationName: string; organizationCode: string; fullName: string; email: string; password: string }
export interface AuthResponse { accessToken: string; expiresIn: number; user: UserDto }
export interface HealthDto { status: 'ok' | 'degraded'; db: 'up' | 'down'; redis: 'up' | 'down' }
