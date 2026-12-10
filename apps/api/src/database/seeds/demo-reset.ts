import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { readEnv } from '../../config/env';
import { buildDataSourceOptions } from '../data-source';
import { runSeed } from './seed';

/** Raised for every refusal; the CLI maps it to exit code 1 so the deploy (migrate step) fails. */
export class DemoResetError extends Error {}

export interface DemoResetOptions {
  /** Raw DEMO_RESET_TOKEN. Empty/whitespace/undefined = do nothing. */
  token: string | undefined;
  storageRoot: string;
  /** Re-seed after the delete (the normal seed). */
  reseed: (ds: DataSource) => Promise<void>;
  log?: (line: string) => void;
}
export type DemoResetResult =
  | { status: 'skipped-unset' }
  | { status: 'skipped-consumed'; consumedAt: Date }
  | { status: 'reset'; orgs: string[]; rows: number; files: number };

export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

/**
 * Every base table with an `organization_id` column except `organizations` itself, read from the live schema (not a hand list), so a table
 * added later is covered automatically. Ordered children-before-parents by the foreign keys among them.
 */
export async function tenantTablesInDeleteOrder(ds: DataSource): Promise<string[]> {
  const tables = ((await ds.query(
    "SELECT c.TABLE_NAME AS t FROM information_schema.COLUMNS c JOIN information_schema.TABLES x ON x.TABLE_SCHEMA = c.TABLE_SCHEMA AND x.TABLE_NAME = c.TABLE_NAME AND x.TABLE_TYPE = 'BASE TABLE' WHERE c.TABLE_SCHEMA = DATABASE() AND c.COLUMN_NAME = 'organization_id' AND c.TABLE_NAME <> 'organizations' ORDER BY c.TABLE_NAME",
  )) as { t: string }[]).map((r) => r.t);
  const set = new Set(tables);
  const fks = (await ds.query(
    'SELECT TABLE_NAME AS child, REFERENCED_TABLE_NAME AS parent FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL',
  )) as { child: string; parent: string }[];
  // `blockers[t]` = tenant tables that reference t and must be deleted first.
  const blockers = new Map(tables.map((t) => [t, new Set<string>()]));
  for (const { child, parent } of fks) if (child !== parent && set.has(child) && set.has(parent)) blockers.get(parent)!.add(child);
  const order: string[] = [];
  const left = new Set(tables);
  while (left.size) {
    const ready = [...left].filter((t) => [...blockers.get(t)!].every((b) => !left.has(b)));
    if (!ready.length) throw new DemoResetError(`Foreign-key cycle among tenant tables: ${[...left].join(', ')}`);
    for (const t of ready) { order.push(t); left.delete(t); }
  }
  return order;
}

/**
 * Operator-triggered, one-shot restore of the demo orgs (organizations.is_demo = 1) to their seeded state. Deletes ONLY rows whose
 * organization_id belongs to a demo org (plus their files on disk), in one transaction that also records the sha256 of the token, then
 * runs the normal seed. Never DROP/TRUNCATE, never touches non-demo tenants, global tables, or the organizations rows themselves.
 */
export async function runDemoReset(ds: DataSource, opts: DemoResetOptions): Promise<DemoResetResult> {
  const log = opts.log ?? ((l: string) => console.log(l));
  const token = opts.token?.trim();
  if (!token) {
    log('DEMO_RESET_TOKEN not set, demo reset skipped');
    return { status: 'skipped-unset' };
  }
  const tokenHash = hashToken(token);
  const skipped = async (): Promise<DemoResetResult | null> => {
    const [prev] = (await ds.query('SELECT consumed_at AS consumedAt FROM `demo_resets` WHERE token_hash = ?', [tokenHash])) as { consumedAt: Date }[];
    if (!prev) return null;
    log(`DEMO_RESET_TOKEN already consumed at ${new Date(prev.consumedAt).toISOString()}, skipped`);
    return { status: 'skipped-consumed', consumedAt: new Date(prev.consumedAt) };
  };
  const done = await skipped();
  if (done) return done;

  const tables = await tenantTablesInDeleteOrder(ds);
  let files: string[] = [];
  let rows = 0;
  let orgCodes: string[] = [];
  const outcome = await ds.transaction(async (m) => {
    // Lock the demo org rows for the duration so the id list cannot change underneath the deletes.
    const orgs = (await m.query('SELECT id, code FROM `organizations` WHERE is_demo = 1 FOR UPDATE')) as { id: string; code: string }[];
    if (!orgs.length) throw new DemoResetError('Refusing demo reset: no organization with is_demo = 1 exists.');
    orgCodes = orgs.map((o) => o.code);
    const ids = orgs.map((o) => o.id);
    const marks = ids.map(() => '?').join(',');
    const ins = (await m.query('INSERT IGNORE INTO `demo_resets` (token_hash, orgs) VALUES (?, ?)', [tokenHash, orgCodes.join(',')])) as { affectedRows: number };
    if (!ins.affectedRows) return 'raced' as const; // a concurrent run consumed it first
    files = ((await m.query(`SELECT relative_path AS p FROM \`files\` WHERE organization_id IN (${marks})`, ids)) as { p: string }[]).map((r) => r.p);
    for (const t of tables) {
      const r = (await m.query(`DELETE FROM \`${t}\` WHERE organization_id IN (${marks})`, ids)) as { affectedRows: number };
      rows += r.affectedRows;
    }
    return 'ok' as const;
  });
  if (outcome === 'raced') return (await skipped()) ?? { status: 'skipped-unset' };

  // Committed: now the bytes. Only paths of the demo orgs' own `files` rows, and only inside STORAGE_ROOT.
  const root = resolve(opts.storageRoot);
  let removed = 0;
  for (const p of files) {
    const abs = resolve(root, p);
    if (isAbsolute(p) || relative(root, abs).startsWith('..')) { log(`skip file outside storage root: ${p}`); continue; }
    await rm(abs, { force: true });
    removed++;
  }
  await opts.reseed(ds);
  log(`Demo reset done: orgs ${orgCodes.join(', ')} (rows deleted ${rows}, files removed ${removed}), re-seeded`);
  return { status: 'reset', orgs: orgCodes, rows, files: removed };
}

async function main() {
  const token = process.env.DEMO_RESET_TOKEN;
  if (!token?.trim()) { console.log('DEMO_RESET_TOKEN not set, demo reset skipped'); return; }
  // A reset without the re-seed would leave the demo empty.
  if (process.env.SEED_DEMO === 'false') throw new DemoResetError('Refusing demo reset: SEED_DEMO=false would leave the demo orgs empty.');
  const ds = await new DataSource(buildDataSourceOptions()).initialize();
  try {
    await runDemoReset(ds, { token, storageRoot: readEnv().storageRoot, reseed: runSeed });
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
