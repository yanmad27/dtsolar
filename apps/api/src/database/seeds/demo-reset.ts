import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { lstat, realpath, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { DataSource, type EntityManager } from 'typeorm';
import { readEnv } from '../../config/env';
import { buildDataSourceOptions } from '../data-source';
import { runSeed } from './seed';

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
    "SELECT c.TABLE_NAME AS t FROM information_schema.COLUMNS c JOIN information_schema.TABLES x ON x.TABLE_SCHEMA = c.TABLE_SCHEMA AND x.TABLE_NAME = c.TABLE_NAME AND x.TABLE_TYPE = 'BASE TABLE' WHERE c.TABLE_SCHEMA = DATABASE() AND c.COLUMN_NAME = 'organization_id' AND c.TABLE_NAME <> 'organizations' ORDER BY c.TABLE_NAME",
  )) as { t: string }[]).map((r) => r.t);
  const set = new Set(tables);
  const kcu = (await ds.query(
    'SELECT k.CONSTRAINT_NAME AS name, k.TABLE_NAME AS child, k.COLUMN_NAME AS childCol, k.REFERENCED_TABLE_NAME AS parent, k.REFERENCED_COLUMN_NAME AS parentCol, r.DELETE_RULE AS delRule FROM information_schema.KEY_COLUMN_USAGE k JOIN information_schema.REFERENTIAL_CONSTRAINTS r ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME AND r.TABLE_NAME = k.TABLE_NAME WHERE k.TABLE_SCHEMA = DATABASE() AND k.REFERENCED_TABLE_NAME IS NOT NULL ORDER BY k.CONSTRAINT_NAME, k.ORDINAL_POSITION',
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
  const esc = (n: string) => m.connection.driver.escape(n);
  const marks = demoIds.map(() => '?').join(',');
  for (const f of fks) {
    const join = f.cols.map((c) => `c.${esc(c.child)} = p.${esc(c.parent)}`).join(' AND ');
    const sql = `SELECT COUNT(*) AS n FROM ${esc(f.child)} c JOIN ${esc(f.parent)} p ON ${join} WHERE c.organization_id NOT IN (${marks}) AND p.organization_id IN (${marks})`;
    const [{ n }] = (await m.query(sql, [...demoIds, ...demoIds])) as { n: string }[];
    if (Number(n) > 0) throw new DemoResetError(`Refusing demo reset: ${n} row(s) in \`${f.child}\` (FK ${f.name}) belong to a non-demo organization but reference \`${f.parent}\` rows of a demo organization.`);
  }
}

const isDup = (e: unknown) => ((e as { code?: string; driverError?: { code?: string } })?.code ?? (e as { driverError?: { code?: string } })?.driverError?.code) === 'ER_DUP_ENTRY';

/**
 * Operator-triggered, one-shot restore of the demo orgs (organizations.is_demo = 1) to their seeded state. Deletes ONLY rows whose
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
  // One reset at a time per database: a dedicated connection holds a MySQL named lock around the WHOLE run (ledger check -> delete -> finish),
  // so a concurrent run with the same token can only start after the first one is `done` and then skips.
  const lockConn = ds.createQueryRunner();
  await lockConn.connect();
  try {
    const [got] = (await lockConn.query('SELECT GET_LOCK(?, ?) AS ok', ['dtsolar_demo_reset', opts.lockTimeoutSeconds ?? 600])) as { ok: string | number | null }[];
    if (Number(got.ok) !== 1) throw new DemoResetError('Could not acquire the demo reset lock (another reset is still running); redeploy later.');
    try {
      return await runLocked(ds, opts, token, log);
    } finally {
      await lockConn.query('SELECT RELEASE_LOCK(?)', ['dtsolar_demo_reset']).catch(() => undefined);
    }
  } finally {
    await lockConn.release();
  }
}

async function runLocked(ds: DataSource, opts: DemoResetOptions, token: string, log: (l: string) => void): Promise<DemoResetResult> {
  const tokenHash = hashToken(token);
  const [prev] = (await ds.query('SELECT status, orgs, file_manifest AS manifest, consumed_at AS consumedAt FROM `demo_resets` WHERE token_hash = ?', [tokenHash])) as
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
  const esc = (n: string) => ds.driver.escape(n);
  let manifest: string[] = [];
  let rows = 0;
  let orgCodes: string[] = [];
  // READ COMMITTED: no gap locks, so concurrent signups/inserts of other tenants are never blocked by the deletes.
  const outcome = await ds.transaction('READ COMMITTED', async (m) => {
    const found = (await m.query('SELECT id FROM `organizations` WHERE is_demo = 1')) as { id: string }[];
    if (!found.length) throw new DemoResetError('Refusing demo reset: no organization with is_demo = 1 exists.');
    // Lock exactly the demo org rows, by primary key (a plain is_demo scan would lock every organizations row).
    const orgs = (await m.query(`SELECT id, code FROM \`organizations\` WHERE id IN (${found.map(() => '?').join(',')}) AND is_demo = 1 FOR UPDATE`, found.map((o) => o.id))) as { id: string; code: string }[];
    if (!orgs.length) throw new DemoResetError('Refusing demo reset: no organization with is_demo = 1 exists.');
    orgCodes = orgs.map((o) => o.code);
    const ids = orgs.map((o) => o.id);
    const marks = ids.map(() => '?').join(',');
    // Lock the demo-owned rows of every parent table that has an incoming tenant FK BEFORE the preflight: a concurrent child insert then waits on
    // the FK shared lock until we commit, by when the parent is gone and the insert fails instead of cascading.
    for (const t of plan.lockParents) await m.query(`SELECT 1 FROM ${esc(t)} WHERE organization_id IN (${marks}) FOR UPDATE`, ids);
    await preflightCrossTenantFks(m, plan.fks, ids);
    const keep = await preservedSet(m, ids, marks);
    if (keep.sites.length) {
      // A preserved table must not depend on a table that is wiped (the delete would fail midway, or leave dangling rows): refuse up front.
      const kept = new Set<string>(PRESERVED_TABLES);
      const bad = plan.fks.find((f) => kept.has(f.child) && !kept.has(f.parent) && f.child !== f.parent);
      if (bad) throw new DemoResetError(`Refusing demo reset: preserved table \`${bad.child}\` (FK ${bad.name}) references \`${bad.parent}\`, which a reset wipes.`);
      log(`demo reset: preserving ${keep.sites.length} vendor-mode site(s) (${keep.sites.join(',')}) and ${keep.customers.length} customer(s) of demo orgs with allow_real_connections`);
    }
    await opts.afterPreflight?.(m);
    manifest = ((await m.query(`SELECT relative_path AS p FROM \`files\` WHERE organization_id IN (${marks})`, ids)) as { p: string }[]).map((r) => r.p);
    try {
      await m.query('INSERT INTO `demo_resets` (token_hash, orgs, status, file_manifest) VALUES (?, ?, ?, ?)', [tokenHash, orgCodes.join(','), 'committed', JSON.stringify(manifest)]);
    } catch (e) {
      if (isDup(e)) return 'raced' as const; // a concurrent run recorded this token first
      throw e;
    }
    for (const t of plan.order) {
      const selfCols = plan.selfRef.get(t);
      if (selfCols) { // self-referencing FK: null the links first (fails safe via rollback when a column is NOT NULL)
        const kc = keepClause(t, keep);
        for (const c of new Set(selfCols.filter((x) => x !== 'organization_id'))) await m.query(`UPDATE ${esc(t)} SET ${esc(c)} = NULL WHERE organization_id IN (${marks})${kc.sql}`, [...ids, ...kc.params]);
      }
      const kc = keepClause(t, keep);
      const r = (await m.query(`DELETE FROM ${esc(t)} WHERE organization_id IN (${marks})${kc.sql}`, [...ids, ...kc.params])) as { affectedRows: number };
      rows += r.affectedRows;
    }
    if (keep.sites.length) await settlePreserved(m, keep, log);
    await opts.beforeCommit?.(m);
    return 'ok' as const;
  });
  if (outcome === 'raced') return runLocked(ds, opts, token, log); // re-read the ledger (we hold the named lock)
  return finish(ds, opts, tokenHash, orgCodes, manifest, rows, 'reset', log);
}

/** Tables whose rows of a preserved vendor-mode site survive a reset. Everything else hanging off that site is wiped as before. */
export const PRESERVED_TABLES = ['sites', 'customers', 'devices', 'vendor_connections', 'vendor_readings'] as const;

/**
 * Vendor-mode sites (`telemetry_source = 'vendor'`, not soft-deleted) of demo orgs that carry `allow_real_connections` = 1, plus their customers.
 * They hold the one real connection of the PoC; a reset must not destroy it. Keyed on the site's mode, never on a hard-coded id.
 */
async function preservedSet(m: EntityManager, ids: string[], marks: string): Promise<{ sites: string[]; customers: string[] }> {
  const rows = (await m.query(`SELECT s.id AS id, s.customer_id AS customerId FROM \`sites\` s JOIN \`organizations\` o ON o.id = s.organization_id WHERE s.organization_id IN (${marks}) AND o.allow_real_connections = 1 AND s.telemetry_source = 'vendor' AND s.deleted_at IS NULL`, ids)) as { id: string; customerId: string }[];
  return { sites: rows.map((r) => String(r.id)), customers: [...new Set(rows.map((r) => String(r.customerId)))] };
}

function keptWhere(t: string, keep: { sites: string[]; customers: string[] }): { sql: string; params: string[] } {
  const list = t === 'customers' ? keep.customers : keep.sites;
  const col = t === 'sites' || t === 'customers' ? 'id' : 'site_id';
  return { sql: `\`${col}\` IN (${list.map(() => '?').join(',')})`, params: list };
}

/**
 * Users are wiped and re-seeded with new ids, so `created_by`/`updated_by` of a preserved row would point at an unrelated (or missing) user: they carry no FK, and are
 * nulled where nullable. Logs kept row counts per table (no values).
 */
async function settlePreserved(m: EntityManager, keep: { sites: string[]; customers: string[] }, log: (l: string) => void): Promise<void> {
  const counts: string[] = [];
  for (const t of PRESERVED_TABLES) {
    const w = keptWhere(t, keep);
    const cols = ((await m.query("SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME IN ('created_by', 'updated_by') AND IS_NULLABLE = 'YES'", [t])) as { c: string }[]).map((r) => r.c);
    if (cols.length) await m.query(`UPDATE \`${t}\` SET ${cols.map((c) => `\`${c}\` = NULL`).join(', ')} WHERE ${w.sql}`, w.params);
    const [n] = (await m.query(`SELECT COUNT(*) AS n FROM \`${t}\` WHERE ${w.sql}`, w.params)) as { n: string }[];
    counts.push(`${t}=${n.n}`);
  }
  log(`demo reset: kept rows ${counts.join(' ')}`);
}

/** `AND NOT (...)` clause for DELETE/UPDATE of table `t` (empty when nothing is preserved there). */
function keepClause(t: string, keep: { sites: string[]; customers: string[] }): { sql: string; params: string[] } {
  const col = t === 'sites' ? 'id' : t === 'customers' ? 'id' : ['devices', 'vendor_connections', 'vendor_readings'].includes(t) ? 'site_id' : null;
  const list = t === 'customers' ? keep.customers : keep.sites;
  if (!col || !list.length) return { sql: '', params: [] };
  return { sql: ` AND \`${col}\` NOT IN (${list.map(() => '?').join(',')})`, params: list };
}

async function finish(ds: DataSource, opts: DemoResetOptions, tokenHash: string, orgs: string[], manifest: string[], rows: number, kind: 'reset' | 'resumed', log: (l: string) => void): Promise<DemoResetResult> {
  const removed = await finishCleanup(opts, manifest, log); // best-effort per file: never fails the deploy
  try {
    await opts.reseed(ds);
  } catch (e) {
    throw new DemoResetError(`reset committed; redeploy to finish (resumes automatically). Seed failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  await ds.query("UPDATE `demo_resets` SET status = 'done', done_at = CURRENT_TIMESTAMP(3) WHERE token_hash = ?", [tokenHash]);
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
