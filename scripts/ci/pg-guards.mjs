#!/usr/bin/env node
// Temporary CI guards for the PostgreSQL migration (#304, plan §2.2). Remove with sub-PR 8 once PG_PENDING is empty.
//   ratchet       print the PG_PENDING list; fail if it has an entry not on the base branch (BASE_REF), lists a missing file, or the ignore line was altered
//   migrate-step  once a *PostgresBaseline* migration exists, fail unless ci.yml has an unconditional `npm run db:migrate` step
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const JEST = 'apps/api/jest.config.js';

function parsePending(src) {
  const m = /const PG_PENDING = \[([\s\S]*?)\];/.exec(src);
  if (!m) return null;
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const IGNORE_LINE = /^\s*testPathIgnorePatterns: \['\/node_modules\/', \.\.\.PG_PENDING\.map\(.*\)\],\s*$/m;

function ratchet() {
  const src = readFileSync(join(root, JEST), 'utf8');
  const current = parsePending(src);
  let fail = false;
  // The list must stay the one jest reads: the ignore option may hold only '/node_modules/' and the PG_PENDING mapping.
  if (!current || !IGNORE_LINE.test(src) || (src.match(/testPathIgnorePatterns/g) ?? []).length !== 1) {
    console.error(`::error::${JEST} must keep \`const PG_PENDING = [...]\` and a single \`testPathIgnorePatterns: ['/node_modules/', ...PG_PENDING.map(...)]\` line`);
    return 1;
  }
  console.log(`PG_PENDING (${current.length}):\n${current.map((p) => `  ${p}`).join('\n')}`);
  for (const p of current) if (!existsSync(join(root, 'apps/api', p))) { console.error(`::error::PG_PENDING lists a missing spec: ${p}`); fail = true; }
  const base = process.env.BASE_REF;
  let baseline = null;
  if (base) {
    // Any git failure here is a hard error (never silently weaken the ratchet). NO_FETCH=1 is for local testing only.
    if (!process.env.NO_FETCH) git('fetch', '--no-tags', '--depth=1', 'origin', base);
    git('rev-parse', '--verify', '--quiet', `origin/${base}^{commit}`); // throws if the base ref is missing
    let hasFile = true;
    try { git('cat-file', '-e', `origin/${base}:${JEST}`); } catch { hasFile = false; }
    baseline = hasFile ? parsePending(git('show', `origin/${base}:${JEST}`)) : null;
    if (!baseline) console.log(`base ${base} has no PG_PENDING list yet: this PR's list is the baseline`);
  }
  console.log(`PG_PENDING ratchet: ${current.length} now, ${baseline ? baseline.length : current.length} on base${base ? ` (${base})` : ''}`);
  if (baseline) {
    const added = current.filter((p) => !baseline.includes(p));
    if (added.length) { console.error(`::error::PG_PENDING gained entries not on ${base}: ${added.join(', ')}; pended specs must not be added`); fail = true; }
  }
  return fail ? 1 : 0;
}

function migrateStep() {
  const dir = join(root, 'apps/api/src/database/migrations');
  const hasBaseline = existsSync(dir) && readdirSync(dir).some((f) => f.includes('PostgresBaseline'));
  if (!hasBaseline) { console.log('No PostgresBaseline migration yet: db:migrate is allowed to be conditional'); return 0; }
  const lines = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8').split('\n');
  const i = lines.findIndex((l) => /^\s*-?\s*run:\s*npm run db:migrate\s*$/.test(l));
  if (i < 0) { console.error('::error::ci.yml has no `npm run db:migrate` step'); return 1; }
  let s = i; while (s > 0 && !/^\s*- /.test(lines[s])) s--;
  let e = i + 1; while (e < lines.length && !/^\s*- /.test(lines[e])) e++;
  if (lines.slice(s, e).some((l) => /^\s*(- )?if:/.test(l))) { console.error('::error::the db:migrate step in ci.yml must not have an `if:` once the PostgreSQL baseline exists'); return 1; }
  console.log('db:migrate step present and unconditional'); return 0;
}

const cmd = process.argv[2];
process.exit(cmd === 'ratchet' ? ratchet() : cmd === 'migrate-step' ? migrateStep() : (console.error('usage: pg-guards.mjs ratchet|migrate-step'), 2));
