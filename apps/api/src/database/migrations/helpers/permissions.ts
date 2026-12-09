import type { QueryRunner } from 'typeorm';

/** role code → permission codes. Applies to the role rows of EVERY organization. */
export type PermissionGrantMap = Record<string, readonly string[]>;

/** Append permissions to roles of all orgs. Idempotent (skips ones already present). Use in a feature's grant migration `up`. */
export async function grantPermissions(q: QueryRunner, grants: PermissionGrantMap): Promise<void> {
  for (const [role, perms] of Object.entries(grants)) {
    for (const p of perms) {
      await q.query(
        'UPDATE `roles` SET `permissions` = JSON_ARRAY_APPEND(`permissions`, \'$\', ?) WHERE `code` = ? AND NOT JSON_CONTAINS(`permissions`, JSON_QUOTE(?))',
        [p, role, p],
      );
    }
  }
}

/** Remove permissions from the listed roles of all orgs. Idempotent. Use in a feature's grant migration `down`. */
export async function revokePermissions(q: QueryRunner, grants: PermissionGrantMap): Promise<void> {
  for (const [role, perms] of Object.entries(grants)) {
    for (const p of perms) {
      await q.query(
        'UPDATE `roles` SET `permissions` = JSON_REMOVE(`permissions`, JSON_UNQUOTE(JSON_SEARCH(`permissions`, \'one\', ?))) WHERE `code` = ? AND JSON_SEARCH(`permissions`, \'one\', ?) IS NOT NULL',
        [p, role, p],
      );
    }
  }
}
