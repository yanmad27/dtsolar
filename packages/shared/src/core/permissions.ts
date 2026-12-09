/**
 * Permission machinery. Core owns the roles and the registry; every feature declares its own
 * codes + per-role grants in its own file under features/ via `definePermissions` (see docs/backend-core.md).
 * ROLE_PERMISSIONS is composed from the registry, so adding a feature never edits core.
 */
export enum RoleCode {
  OWNER = 'OWNER',
  MANAGER = 'MANAGER',
  TECHNICIAN = 'TECHNICIAN',
  VIEWER = 'VIEWER',
}

export const ROLE_LABELS: Record<RoleCode, string> = {
  [RoleCode.OWNER]: 'Chủ sở hữu',
  [RoleCode.MANAGER]: 'Quản lý',
  [RoleCode.TECHNICIAN]: 'Kỹ thuật viên',
  [RoleCode.VIEWER]: 'Người xem',
};

export const ROLE_CODES = Object.values(RoleCode);

/** Grants for the non-owner roles; OWNER always receives every registered permission. */
export type PermissionGrants = Partial<Record<Exclude<RoleCode, RoleCode.OWNER>, readonly string[]>>;

const registered = new Set<string>();
const granted: Record<string, Set<string>> = { MANAGER: new Set(), TECHNICIAN: new Set(), VIEWER: new Set() };

/** A permission value returned by `definePermissions` (literal type + brand): typos in plain strings do not satisfy it. */
export type RegisteredPermission = string & { readonly __registeredPermission: true };

/** Register a feature's permission codes and the roles that get them. Returns `codes` with literal, branded value types. */
export function definePermissions<const C extends Record<string, string>>(codes: C, grants: PermissionGrants): { readonly [K in keyof C]: C[K] & RegisteredPermission } {
  for (const c of Object.values(codes)) registered.add(c);
  for (const [role, perms] of Object.entries(grants)) {
    for (const p of perms ?? []) {
      if (!Object.values(codes).includes(p)) throw new Error(`definePermissions: ${p} is not one of the declared codes`);
      granted[role].add(p);
    }
  }
  return codes as { readonly [K in keyof C]: C[K] & RegisteredPermission };
}

export const allPermissions = (): string[] => [...registered];
export const permissionsForRole = (role: RoleCode): string[] =>
  role === RoleCode.OWNER ? allPermissions() : [...(granted[role] ?? [])];

/** Live view over the registry: `ROLE_PERMISSIONS[role]` reflects every feature loaded so far. */
export const ROLE_PERMISSIONS = Object.defineProperties({} as Record<RoleCode, string[]>,
  Object.fromEntries(ROLE_CODES.map((r) => [r, { enumerable: true, get: () => permissionsForRole(r) }])));
