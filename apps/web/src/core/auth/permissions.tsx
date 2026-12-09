'use client';
import type { ReactNode } from 'react';
import type { PermissionCode } from '@dt/shared';
import { useAuth } from '@/lib/api/auth';

/** True when the signed-in user holds the permission (or all/any of a list). UI convenience only; the API enforces. */
export function usePermission(permission: PermissionCode | PermissionCode[], mode: 'all' | 'any' = 'all'): boolean {
  const { user } = useAuth();
  return hasPermission(user?.permissions, permission, mode);
}

export function hasPermission(held: readonly string[] | undefined, permission: PermissionCode | PermissionCode[], mode: 'all' | 'any' = 'all'): boolean {
  if (!held) return false;
  const need = Array.isArray(permission) ? permission : [permission];
  if (need.length === 0) return true;
  return mode === 'any' ? need.some((p) => held.includes(p)) : need.every((p) => held.includes(p));
}

/** Renders children only when permitted, else `fallback` (default nothing). */
export function Can({ permission, mode, fallback = null, children }: { permission: PermissionCode | PermissionCode[]; mode?: 'all' | 'any'; fallback?: ReactNode; children: ReactNode }) {
  return <>{usePermission(permission, mode) ? children : fallback}</>;
}
