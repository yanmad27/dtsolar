import type { QueryRunner } from 'typeorm';

/** role code → permission codes. Applies to the role rows of EVERY organization. */
export type PermissionGrantMap = Record<string, readonly string[]>;

/** Parse a roles.permissions value (jsonb arrives parsed from pg; tolerate a JSON string). */
const parsePerms = (v: string | string[] | null): string[] => (typeof v === 'string' ? JSON.parse(v) : v) ?? [];

/** Append permissions to roles of all orgs. Idempotent (skips ones already present). Read-modify-write in JS on jsonb. Use in a feature's grant migration `up`. */
export async function grantPermissions(q: QueryRunner, grants: PermissionGrantMap): Promise<void> {
  for (const [role, perms] of Object.entries(grants)) {
    const rows: { id: string; permissions: string | string[] | null }[] = await q.query('SELECT "id", "permissions" FROM "roles" WHERE "code" = $1', [role]);
    for (const r of rows) {
      const cur = parsePerms(r.permissions);
      const next = [...cur, ...perms.filter((p, i) => !cur.includes(p) && perms.indexOf(p) === i)];
      if (next.length !== cur.length) await q.query('UPDATE "roles" SET "permissions" = $1::jsonb WHERE "id" = $2', [JSON.stringify(next), r.id]);
    }
  }
}

/**
 * Remove permissions from the listed roles of all orgs. Idempotent. Exact string equality (read-modify-write in JS):
 * `jsonb_path`/LIKE-style matching would treat `_`/`%` in codes as wildcards and remove look-alike codes.
 */
export async function revokePermissions(q: QueryRunner, grants: PermissionGrantMap): Promise<void> {
  for (const [role, perms] of Object.entries(grants)) {
    const drop = new Set(perms);
    const rows: { id: string; permissions: string | string[] | null }[] = await q.query('SELECT "id", "permissions" FROM "roles" WHERE "code" = $1', [role]);
    for (const r of rows) {
      const cur = parsePerms(r.permissions);
      const next = cur.filter((p) => !drop.has(p));
      if (next.length !== cur.length) await q.query('UPDATE "roles" SET "permissions" = $1::jsonb WHERE "id" = $2', [JSON.stringify(next), r.id]);
    }
  }
}
