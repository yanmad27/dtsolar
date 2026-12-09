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

/**
 * Remove permissions from the listed roles of all orgs. Idempotent. Exact string equality (read-modify-write in JS):
 * JSON_SEARCH would treat `_`/`%` in codes as wildcards and remove look-alike codes.
 */
export async function revokePermissions(q: QueryRunner, grants: PermissionGrantMap): Promise<void> {
  for (const [role, perms] of Object.entries(grants)) {
    const drop = new Set(perms);
    const rows: { id: string; permissions: string | string[] | null }[] = await q.query('SELECT `id`, `permissions` FROM `roles` WHERE `code` = ?', [role]);
    for (const r of rows) {
      const cur: string[] = (typeof r.permissions === 'string' ? JSON.parse(r.permissions) : r.permissions) ?? [];
      const next = cur.filter((p) => !drop.has(p));
      if (next.length !== cur.length) await q.query('UPDATE `roles` SET `permissions` = ? WHERE `id` = ?', [JSON.stringify(next), r.id]);
    }
  }
}
