import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { lstat, realpath, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { DataSource, type EntityManager } from 'typeorm';
import { readEnv } from '../../config/env';
import { buildDataSourceOptions } from '../data-source';
import { runSeed } from './seed';
import { inList, quoteId } from '../../core/sql';

/** Raised for every refusal/failure; the CLI maps it to exit code 1 so the deploy (migrate step) fails. */
export class DemoResetError extends Error {}

export interface DemoResetOptions {
  /** Raw DEMO_RESET_TOKEN. Empty/whitespace/undefined = do nothing. */
  token: string | undefined;
  storageRoot: string;
  /** Re-seed after the delete (the normal seed). */
  reseed: (ds: DataSource) => Promise<void>;
  /** false = SEED_DEMO=false: a NEW reset is refused (the demo would stay empty). Consumed/unset tokens are unaffected. */
  seedDemo?: boolean;
  log?: (line: string) => void;
  /** Test seams. `afterPreflight`/`beforeCommit` run inside the delete transaction (after the FK preflight / after the deletes); `removeFile` replaces the unlink of one validated file. */
  afterPreflight?: (m: EntityManager) => Promise<void>;
  beforeCommit?: (m: EntityManager) => Promise<void>;
  /** Seconds to wait for the process-wide named lock (default 600). */
  lockTimeoutSeconds?: number;
  removeFile?: (absPath: string) => Promise<void>;
}
export type DemoResetResult =
  | { status: 'skipped-unset' }
  | { status: 'skipped-consumed'; consumedAt: Date }
  | { status: 'reset' | 'resumed'; orgs: string[]; rows: number; files: number };

export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

interface Fk { name: string; child: string; parent: string; rule: string; cols: { child: string; parent: string }[] }
interface Plan { order: string[]; fks: Fk[]; selfRef: Map<string, string[]>; lockParents: string[] }

/**
 * Every base table with an `organization_id` column except `organizations` itself, read from the live schema (not a hand list), so a table
 * added later is covered automatically. Ordered children-before-parents by the foreign keys among them.
 */
export async function tenantTablesInDeleteOrder(ds: DataSource): Promise<string[]> {
  return (await planDelete(ds)).order;
}

async function planDelete(ds: DataSource): Promise<Plan> {
  const tables = ((await ds.query(
    "SELECT c.table_name AS t FROM information_schema.columns c JOIN information_schema.tables x ON x.table_schema = c.table_schema AND x.table_name = c.table_name AND x.table_type = 'BASE TABLE' WHERE c.table_schema = current_schema() AND c.column_name = 'organization_id' AND c.table_name <> 'organizations' ORDER BY c.table_name",
  )) as { t: string }[]).map((r) => r.t);
  const set = new Set(tables);
  // pg_constraint (not information_schema: that view hides constraints the role does not own). conparentid = 0 skips the per-partition copies of an FK.
  const kcu = (await ds.query(
    `SELECT con.conname AS name, cl.relname AS child, ca.attname AS "childCol", pcl.relname AS parent, pa.attname AS "parentCol",
       CASE con.confdeltype WHEN 'c' THEN 'CASCADE' WHEN 'n' THEN 'SET NULL' WHEN 'd' THEN 'SET DEFAULT' WHEN 'r' THEN 'RESTRICT' ELSE 'NO ACTION' END AS "delRule"
     FROM pg_constraint con
     JOIN pg_class cl ON cl.oid = con.conrelid
     JOIN pg_namespace n ON n.oid = cl.relnamespace
     JOIN pg_class pcl ON pcl.oid = con.confrelid
     CROSS JOIN LATERAL unnest(con.conkey, con.confkey) WITH ORDINALITY AS u(ck, pk, ord)
     JOIN pg_attribute ca ON ca.attrelid = con.conrelid AND ca.attnum = u.ck
     JOIN pg_attribute pa ON pa.attrelid = con.confrelid AND pa.attnum = u.pk
     WHERE con.contype = 'f' AND con.conparentid = 0 AND n.nspname = current_schema()
     ORDER BY con.conname, u.ord`,
  )) as { name: string; child: string; childCol: string; parent: string; parentCol: string; delRule: string }[];
  const byName = new Map<string, Fk>();
  for (const r of kcu) {
    const k = `${r.child}.${r.name}`;
    const fk = byName.get(k) ?? { name: r.name, child: r.child, parent: r.parent, rule: r.delRule, cols: [] };
    fk.cols.push({ child: r.childCol, parent: r.parentCol });
    byName.set(k, fk);
  }
  const all = [...byName.values()];
  // A child table WITHOUT organization_id that cascades/nulls on a tenant parent could lose or alter rows we cannot scope: refuse before anything runs.
  const unscoped = all.find((f) => set.has(f.parent) && !set.has(f.child) && (f.rule === 'CASCADE' || f.rule === 'SET NULL'));
  if (unscoped) throw new DemoResetError(`Refusing demo reset: table \`${unscoped.child}\` (FK ${unscoped.name}, ON DELETE ${unscoped.rule}) references tenant table \`${unscoped.parent}\` but has no organization_id, so its rows cannot be scoped to demo orgs.`);
  const fks = all.filter((f) => set.has(f.child) && set.has(f.parent));
  const blockers = new Map(tables.map((t) => [t, new Set<string>()]));
  const selfRef = new Map<string, string[]>();
  for (const f of fks) {
    if (f.child === f.parent) selfRef.set(f.child, [...(selfRef.get(f.child) ?? []), ...f.cols.map((c) => c.child)]);
    else blockers.get(f.parent)!.add(f.child);
  }
  const order: string[] = [];
  const left = new Set(tables);
  while (left.size) {
    const ready = [...left].filter((t) => [...blockers.get(t)!].every((b) => !left.has(b)));
    if (!ready.length) throw new DemoResetError(`Foreign-key cycle among tenant tables: ${[...left].join(', ')}`);
    for (const t of ready) { order.push(t); left.delete(t); }
  }
  return { order, fks, selfRef, lockParents: [...new Set(fks.filter((f) => f.child !== f.parent).map((f) => f.parent))] };
}

/**
 * Removes ONE manifest path if (and only if) it is a regular file whose canonical location is inside STORAGE_ROOT. Rejects empty/absolute paths and
 * `..` segments, requires the real parent directory to be inside the real root, and refuses symlinks. Returns true when a file was removed.
 */
export async function removeContained(root: string, rel: string, remove: (abs: string) => Promise<void> = unlink): Promise<boolean> {
  if (!rel || isAbsolute(rel) || rel.split(/[\\/]/).includes('..')) throw new Error(`unsafe path ${JSON.stringify(rel)}`);
  const abs = resolve(root, rel);
  const lexical = relative(root, abs);
  if (!lexical || lexical.startsWith('..') || isAbsolute(lexical)) throw new Error(`path escapes storage root: ${rel}`);
  const realRoot = await realpath(root).catch(() => null);
  const realParent = await realpath(dirname(abs)).catch(() => null);
  if (!realRoot || !realParent) return false; // nothing on disk
  const inside = relative(realRoot, realParent);
  if (inside.startsWith('..') || isAbsolute(inside)) throw new Error(`parent directory resolves outside storage root: ${rel}`);
  const st = await lstat(abs).catch(() => null);
  if (!st) return false;
  if (st.isSymbolicLink()) throw new Error(`refusing symlink: ${rel}`);
  if (!st.isFile()) throw new Error(`not a regular file: ${rel}`);
  await remove(resolve(realParent, abs.split(sep).pop()!));
  return true;
}

async function finishCleanup(opts: DemoResetOptions, manifest: string[], log: (l: string) => void): Promise<number> {
  const root = resolve(opts.storageRoot);
  let removed = 0;
  for (const p of manifest) {
    try { if (await removeContained(root, p, opts.removeFile)) removed++; } catch (e) { log(`demo reset: could not remove file ${JSON.stringify(p)}: ${e instanceof Error ? e.message : String(e)} (continuing)`); }
  }
  return removed;
}

/** Refuses when a foreign key links a NON-demo child row to a demo parent row: deleting the parent could cascade or fail outside the demo scope. */
async function preflightCrossTenantFks(m: EntityManager, fks: Fk[], demoIds: string[]): Promise<void> {
  for (const f of fks) {
    const join = f.cols.map((c) => `c.${quoteId(c.child)} = p.${quoteId(c.parent)}`).join(' AND ');
    const sql = `SELECT COUNT(*) AS n FROM ${quoteId(f.child)} c JOIN ${quoteId(f.parent)} p ON ${join} WHERE NOT (${inList('c.organization_id', 1)}) AND ${inList('p.organization_id', 1)}`;
    const [{ n }] = (await m.query(sql, [demoIds])) as { n: string }[];
    if (Number(n) > 0) throw new DemoResetError(`Refusing demo reset: ${n} row(s) in \`${f.child}\` (FK ${f.name}) belong to a non-demo organization but reference \`${f.parent}\` rows of a demo organization.`);
  }
}

/**
 * Process-wide lock key (pg_advisory_lock takes a bigint). Replaces MySQL GET_LOCK('dtsolar_demo_reset'). Like GET_LOCK it is SESSION level
 * (held on the dedicated connection, released by unlock or when the connection ends), blocks up to the timeout, and a crashed run frees it.
 * Difference: the key space is per database (advisory locks are scoped to the current database), which is the intended scope anyway.
 */
const DEMO_RESET_LOCK_KEY = '7304001';

/**
 * Operator-triggered, one-shot restore of the demo orgs (organizations.is_demo = true) to their seeded state. Deletes ONLY rows whose
 * organization_id belongs to a demo org, in one transaction that also records the token (sha256) and the file cleanup manifest (status
 * `committed`). Then removes the files, runs the normal seed and marks the row `done`. A `committed` row with the same token resumes the
 * file cleanup + seed without deleting again. Never DROP/TRUNCATE; non-demo tenants and the `organizations` rows are never touched.
 */
export async function runDemoReset(ds: DataSource, opts: DemoResetOptions): Promise<DemoResetResult> {
  const log = opts.log ?? ((l: string) => console.log(l));
  const token = opts.token?.trim();
  if (!token) {
    log('DEMO_RESET_TOKEN not set, demo reset skipped');
    return { status: 'skipped-unset' };
  }
  // One reset at a time per database: a dedicated connection holds a PostgreSQL session advisory lock around the WHOLE run (ledger check -> delete -> finish),
  // so a concurrent run with the same token can only start after the first one is `done` and then skips.
  const lockConn = ds.createQueryRunner();
  await lockConn.connect();
  try {
    // GET_LOCK(name, timeout) blocks up to `timeout` seconds. Same here: lock_timeout bounds the blocking pg_advisory_lock (SQLSTATE 55P03 = not acquired);
    // a zero timeout (lock_timeout = 0 would mean "wait forever") uses pg_try_advisory_lock instead.
    const seconds = Math.max(0, opts.lockTimeoutSeconds ?? 600);
    let acquired = false;
    try {
      if (seconds === 0) {
        const [got] = (await lockConn.query('SELECT pg_try_advisory_lock($1::bigint) AS ok', [DEMO_RESET_LOCK_KEY])) as { ok: boolean }[];
        acquired = got.ok === true;
      } else {
        await lockConn.query("SELECT set_config('lock_timeout', $1, false)", [`${Math.ceil(seconds * 1000)}ms`]);
        await lockConn.query('SELECT pg_advisory_lock($1::bigint)', [DEMO_RESET_LOCK_KEY]);
        acquired = true;
      }
    } catch (e) {
      if ((e as { code?: string; driverError?: { code?: string } })?.driverError?.code !== '55P03' && (e as { code?: string }).code !== '55P03') throw e;
    } finally {
      await lockConn.query("SELECT set_config('lock_timeout', '0', false)").catch(() => undefined);
    }
    if (!acquired) throw new DemoResetError('Could not acquire the demo reset lock (another reset is still running); redeploy later.');
    try {
      return await runLocked(ds, opts, token, log);
    } finally {
      await lockConn.query('SELECT pg_advisory_unlock($1::bigint)', [DEMO_RESET_LOCK_KEY]).catch(() => undefined);
    }
  } finally {
    await lockConn.release();
  }
}

async function runLocked(ds: DataSource, opts: DemoResetOptions, token: string, log: (l: string) => void): Promise<DemoResetResult> {
  const tokenHash = hashToken(token);
  const [prev] = (await ds.query('SELECT status, orgs, file_manifest AS manifest, consumed_at AS "consumedAt" FROM demo_resets WHERE token_hash = $1', [tokenHash])) as
    { status: string; orgs: string; manifest: string | string[] | null; consumedAt: Date }[];
  if (prev?.status === 'done') {
    log(`DEMO_RESET_TOKEN already consumed at ${new Date(prev.consumedAt).toISOString()}, skipped`);
    return { status: 'skipped-consumed', consumedAt: new Date(prev.consumedAt) };
  }
  if (prev) { // committed but not finished: resume files + seed only, never delete rows again
    const manifest = (typeof prev.manifest === 'string' ? JSON.parse(prev.manifest) : prev.manifest ?? []) as string[];
    log(`DEMO_RESET_TOKEN consumed at ${new Date(prev.consumedAt).toISOString()} but not finished, resuming file cleanup and seed`);
    return finish(ds, opts, tokenHash, prev.orgs.split(','), manifest, 0, 'resumed', log);
  }
  if (opts.seedDemo === false) throw new DemoResetError('Refusing demo reset: SEED_DEMO=false would leave the demo orgs empty.');

  const plan = await planDelete(ds);
  let manifest: string[] = [];
  let rows = 0;
  let orgCodes: string[] = [];
  // READ COMMITTED: no gap locks, so concurrent signups/inserts of other tenants are never blocked by the deletes.
  const outcome = await ds.transaction('READ COMMITTED', async (m) => {
    const found = (await m.query('SELECT id FROM organizations WHERE is_demo = true')) as { id: string }[];
    if (!found.length) throw new DemoResetError('Refusing demo reset: no organization with is_demo = 1 exists.');
    // Lock exactly the demo org rows, by primary key (a plain is_demo scan would lock every organizations row).
    const orgs = (await m.query(`SELECT id, code FROM organizations WHERE ${inList('id', 1)} AND is_demo = true ORDER BY id FOR UPDATE`, [found.map((o) => o.id)])) as { id: string; code: string }[];
    if (!orgs.length) throw new DemoResetError('Refusing demo reset: no organization with is_demo = 1 exists.');
    orgCodes = orgs.map((o) => o.code);
    const ids = orgs.map((o) => o.id);
    // Lock the demo-owned rows of every parent table that has an incoming tenant FK BEFORE the preflight: a concurrent child insert then waits on
    // the FK shared lock until we commit, by when the parent is gone and the insert fails instead of cascading.
    for (const t of plan.lockParents) await m.query(`SELECT 1 FROM ${quoteId(t)} WHERE ${inList('organization_id', 1)} FOR UPDATE`, [ids]);
    await preflightCrossTenantFks(m, plan.fks, ids);
    const keep = await preservedSet(m, ids);
    if (keep.sites.length) {
      // A preserved table must not depend on a table that is wiped (the delete would fail midway, or leave dangling rows): refuse up front.
      const kept = new Set<string>(PRESERVED_TABLES);
      const bad = plan.fks.find((f) => kept.has(f.child) && !kept.has(f.parent) && f.child !== f.parent);
      if (bad) throw new DemoResetError(`Refusing demo reset: preserved table \`${bad.child}\` (FK ${bad.name}) references \`${bad.parent}\`, which a reset wipes.`);
      log(`demo reset: preserving ${keep.sites.length} vendor-mode site(s) (${keep.sites.join(',')}) and ${keep.customers.length} customer(s) of demo orgs with allow_real_connections`);
    }
    await opts.afterPreflight?.(m);
    manifest = ((await m.query(`SELECT relative_path AS p FROM files WHERE ${inList('organization_id', 1)}`, [ids])) as { p: string }[]).map((r) => r.p);
    // ON CONFLICT instead of catching 23505: a failed statement would abort the whole transaction on PostgreSQL.
    const ins = (await m.query('INSERT INTO demo_resets (token_hash, orgs, status, file_manifest) VALUES ($1, $2, $3, $4::jsonb) ON CONFLICT (token_hash) DO NOTHING RETURNING id', [tokenHash, orgCodes.join(','), 'committed', JSON.stringify(manifest)])) as { id: string }[];
    if (!ins.length) return 'raced' as const; // a concurrent run recorded this token first
    for (const t of plan.order) {
      const selfCols = plan.selfRef.get(t);
      if (selfCols) { // self-referencing FK: null the links first (fails safe via rollback when a column is NOT NULL)
        const kc = keepClause(t, keep);
        for (const c of new Set(selfCols.filter((x) => x !== 'organization_id'))) await m.query(`UPDATE ${quoteId(t)} SET ${quoteId(c)} = NULL WHERE ${inList('organization_id', 1)}${kc.sql}`, [ids, ...kc.params]);
      }
      const kc = keepClause(t, keep);
      // TypeORM's PostgreSQL driver returns [rows, rowCount] for DELETE.
      const [, count] = (await m.query(`DELETE FROM ${quoteId(t)} WHERE ${inList('organization_id', 1)}${kc.sql}`, [ids, ...kc.params])) as [unknown[], number];
      rows += count;
    }
    if (keep.sites.length) await settlePreserved(m, keep, log);
    await opts.beforeCommit?.(m);
    return 'ok' as const;
  });
  if (outcome === 'raced') return runLocked(ds, opts, token, log); // re-read the ledger (we hold the advisory lock)
  return finish(ds, opts, tokenHash, orgCodes, manifest, rows, 'reset', log);
}

/** Tables whose rows of a preserved vendor-mode site survive a reset. Everything else hanging off that site is wiped as before. */
/** `site_stage_history` (by site) and `customer_activities` (by customer) are the lifecycle record of the real site: no FK beyond organization_id, so they can be kept as is. */
export const PRESERVED_TABLES = ['sites', 'customers', 'devices', 'vendor_connections', 'vendor_readings', 'site_stage_history', 'customer_activities'] as const;

/**
 * Vendor-mode sites (`telemetry_source = 'vendor'`, not soft-deleted) of demo orgs that carry `allow_real_connections` = 1, plus their customers.
 * They hold the one real connection of the PoC; a reset must not destroy it. Keyed on the site's mode, never on a hard-coded id.
 */
async function preservedSet(m: EntityManager, ids: string[]): Promise<{ sites: string[]; customers: string[] }> {
  const rows = (await m.query(`SELECT s.id AS id, s.customer_id AS "customerId" FROM sites s JOIN organizations o ON o.id = s.organization_id WHERE ${inList('s.organization_id', 1)} AND o.allow_real_connections = true AND s.telemetry_source = 'vendor' AND s.deleted_at IS NULL`, [ids])) as { id: string; customerId: string }[];
  return { sites: rows.map((r) => String(r.id)), customers: [...new Set(rows.map((r) => String(r.customerId)))] };
}

function keptWhere(t: string, keep: { sites: string[]; customers: string[] }): { sql: string; params: string[][] } {
  const list = t === 'customers' || t === 'customer_activities' ? keep.customers : keep.sites;
  const col = t === 'sites' || t === 'customers' ? 'id' : t === 'customer_activities' ? 'customer_id' : 'site_id';
  return { sql: inList(quoteId(col), 1), params: [list] };
}

/**
 * Users are wiped and re-seeded with new ids, so `created_by`/`updated_by` of a preserved row would point at an unrelated (or missing) user: they carry no FK, and are
 * nulled where nullable. Logs kept row counts per table (no values).
 */
async function settlePreserved(m: EntityManager, keep: { sites: string[]; customers: string[] }, log: (l: string) => void): Promise<void> {
  const counts: string[] = [];
  for (const t of PRESERVED_TABLES) {
    const w = keptWhere(t, keep);
    const cols = ((await m.query("SELECT column_name AS c FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 AND column_name IN ('created_by', 'updated_by') AND is_nullable = 'YES'", [t])) as { c: string }[]).map((r) => r.c);
    if (cols.length) await m.query(`UPDATE ${quoteId(t)} SET ${cols.map((c) => `${quoteId(c)} = NULL`).join(', ')} WHERE ${w.sql}`, w.params);
    const [n] = (await m.query(`SELECT COUNT(*) AS n FROM ${quoteId(t)} WHERE ${w.sql}`, w.params)) as { n: string }[];
    counts.push(`${t}=${n.n}`);
  }
  // A kept activity may point at a site this reset wipes (no FK, so it would dangle): detach it from the site, the customer link stays.
  await m.query(`UPDATE customer_activities SET site_id = NULL WHERE ${inList('customer_id', 1)} AND site_id IS NOT NULL AND NOT (${inList('site_id', 2)})`, [keep.customers, keep.sites]);
  log(`demo reset: kept rows ${counts.join(' ')}`);
}

/** `AND NOT (...)` clause for DELETE/UPDATE of table `t` (empty when nothing is preserved there). */
function keepClause(t: string, keep: { sites: string[]; customers: string[] }): { sql: string; params: string[][] } {
  const col = t === 'sites' ? 'id' : t === 'customers' ? 'id' : t === 'customer_activities' ? 'customer_id' : ['devices', 'vendor_connections', 'vendor_readings', 'site_stage_history'].includes(t) ? 'site_id' : null;
  const list = t === 'customers' || t === 'customer_activities' ? keep.customers : keep.sites;
  if (!col || !list.length) return { sql: '', params: [] };
  return { sql: ` AND NOT (${inList(quoteId(col), 2)})`, params: [list] };
}

async function finish(ds: DataSource, opts: DemoResetOptions, tokenHash: string, orgs: string[], manifest: string[], rows: number, kind: 'reset' | 'resumed', log: (l: string) => void): Promise<DemoResetResult> {
  const removed = await finishCleanup(opts, manifest, log); // best-effort per file: never fails the deploy
  try {
    await opts.reseed(ds);
  } catch (e) {
    throw new DemoResetError(`reset committed; redeploy to finish (resumes automatically). Seed failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  await ds.query("UPDATE demo_resets SET status = 'done', done_at = now() WHERE token_hash = $1", [tokenHash]);
  log(`Demo reset done: orgs ${orgs.join(', ')} (${kind === 'resumed' ? 'resumed, ' : ''}rows deleted ${rows}, files removed ${removed}), re-seeded`);
  return { status: kind, orgs, rows, files: removed };
}

async function main() {
  const token = process.env.DEMO_RESET_TOKEN;
  if (!token?.trim()) { console.log('DEMO_RESET_TOKEN not set, demo reset skipped'); return; }
  const ds = await new DataSource(buildDataSourceOptions()).initialize();
  try {
    await runDemoReset(ds, { token, storageRoot: readEnv().storageRoot, reseed: runSeed, seedDemo: process.env.SEED_DEMO !== 'false' });
  } finally {
    await ds.destroy();
  }
}
if (require.main === module) {
  main().catch((e: unknown) => {
    console.error(`Demo reset FAILED: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
