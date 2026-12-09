/** Contract DTOs (docs/api-contract.md). IDs are decimal strings. */
export enum RoleCode {
  OWNER = 'OWNER',
  MANAGER = 'MANAGER',
  TECHNICIAN = 'TECHNICIAN',
  VIEWER = 'VIEWER',
}

export enum PermissionCode {
  DASHBOARD_READ = 'dashboard:read',
  ALERTS_READ = 'alerts:read',
  ALERTS_ANALYZE = 'alerts:analyze',
  TICKETS_READ = 'tickets:read',
  TICKETS_WRITE = 'tickets:write',
  USERS_READ = 'users:read',
  USERS_WRITE = 'users:write',
  FILES_READ = 'files:read',
  FILES_WRITE = 'files:write',
  CUSTOMERS_READ = 'customers:read',
  CUSTOMERS_WRITE = 'customers:write',
  /** Enqueue maintenance/background jobs (OWNER only). */
  SYSTEM_JOBS = 'system:jobs',
}

export const ROLE_PERMISSIONS: Record<RoleCode, PermissionCode[]> = {
  [RoleCode.OWNER]: Object.values(PermissionCode),
  [RoleCode.MANAGER]: Object.values(PermissionCode).filter((p) => p !== PermissionCode.USERS_WRITE && p !== PermissionCode.SYSTEM_JOBS),
  [RoleCode.TECHNICIAN]: [
    PermissionCode.DASHBOARD_READ, PermissionCode.ALERTS_READ, PermissionCode.TICKETS_READ,
    PermissionCode.TICKETS_WRITE, PermissionCode.FILES_READ, PermissionCode.FILES_WRITE, PermissionCode.CUSTOMERS_READ,
  ],
  [RoleCode.VIEWER]: [
    PermissionCode.DASHBOARD_READ, PermissionCode.ALERTS_READ, PermissionCode.TICKETS_READ, PermissionCode.FILES_READ,
    PermissionCode.CUSTOMERS_READ,
  ],
};

export const ROLE_LABELS: Record<RoleCode, string> = {
  [RoleCode.OWNER]: 'Chủ sở hữu',
  [RoleCode.MANAGER]: 'Quản lý',
  [RoleCode.TECHNICIAN]: 'Kỹ thuật viên',
  [RoleCode.VIEWER]: 'Người xem',
};

export interface UserDto {
  id: string;
  organizationId: string;
  organizationCode: string;
  organizationName: string;
  email: string;
  fullName: string;
  role: RoleCode;
  permissions: PermissionCode[];
}

export interface LoginRequest { organizationCode: string; email: string; password: string }
export interface SignupRequest { organizationName: string; organizationCode: string; fullName: string; email: string; password: string }
export interface AuthResponse { accessToken: string; expiresIn: number; user: UserDto }
export interface ErrorBody { statusCode: number; error: string; message: string; details?: unknown }
export interface HealthDto { status: 'ok' | 'degraded'; db: 'up' | 'down'; redis: 'up' | 'down' }
