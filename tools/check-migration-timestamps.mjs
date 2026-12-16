// CI guard (#105): migration timestamps must be unique, and a PR's new migrations must sort after
// every migration on the base branch (TypeORM orders by the timestamp prefix).
//   node tools/check-migration-timestamps.mjs [--dir <migrations dir>] [--base-ref <git ref> | --base-dir <dir>]
// Without a base only the uniqueness check runs. Only top-level `<digits>-<Name>.ts` files count.
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const DEFAULT_DIR = 'apps/api/src/database/migrations';
const MIGRATION = /^(\d+)-.+\.ts$/;

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const dir = (opt('--dir') ?? DEFAULT_DIR).replace(/\/+$/, '');
const baseRef = opt('--base-ref');
const baseDir = opt('--base-dir');

const onlyMigrations = (names) => names.filter((n) => MIGRATION.test(n) && !n.endsWith('.d.ts'));
const stamp = (name) => BigInt(MIGRATION.exec(name)[1]);

const head = onlyMigrations(readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name));
const errors = [];

const byStamp = new Map();
for (const f of head) {
  const k = stamp(f).toString();
  byStamp.set(k, [...(byStamp.get(k) ?? []), f]);
}
for (const [k, files] of byStamp) {
  if (files.length > 1) errors.push(`Duplicate migration timestamp ${k}: ${files.join(', ')}`);
}

let base;
if (baseRef) {
  // `git ls-tree` lists direct children only; names are prefixed with the tree path.
  const out = execFileSync('git', ['ls-tree', '--name-only', baseRef, `${dir}/`], { encoding: 'utf8' });
  base = onlyMigrations(out.split('\n').filter(Boolean).map((p) => p.slice(p.lastIndexOf('/') + 1)));
} else if (baseDir) {
  base = onlyMigrations(readdirSync(baseDir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name));
}

if (base) {
  const baseSet = new Set(base);
  const max = base.reduce((m, f) => (stamp(f) > m ? stamp(f) : m), -1n);
  const maxFile = base.find((f) => stamp(f) === max);
  for (const f of head.filter((f) => !baseSet.has(f))) {
    if (stamp(f) <= max) {
      errors.push(`New migration ${f} must have a timestamp greater than ${max} (${maxFile}) already on the base branch; rename it with a newer timestamp.`);
    }
  }
}

if (errors.length) {
  console.error(errors.map((e) => `check-migration-timestamps: ${e}`).join('\n'));
  process.exit(1);
}
console.log(`check-migration-timestamps: OK (${head.length} migrations${base ? `, compared with ${base.length} on base` : ', uniqueness only'})`);
