import { definePermissions } from '../core/permissions';

/** Permissions of the original modules (dashboard, alerts, tickets, users, files, system). */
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
  /** Enqueue maintenance/background jobs (OWNER only). */
  SYSTEM_JOBS = 'system:jobs',
}

const P = PermissionCode;
definePermissions(P, {
  MANAGER: Object.values(P).filter((p) => p !== P.USERS_WRITE && p !== P.SYSTEM_JOBS),
  TECHNICIAN: [P.DASHBOARD_READ, P.ALERTS_READ, P.TICKETS_READ, P.TICKETS_WRITE, P.FILES_READ, P.FILES_WRITE],
  VIEWER: [P.DASHBOARD_READ, P.ALERTS_READ, P.TICKETS_READ, P.FILES_READ],
});
