#!/usr/bin/env node
// Temporary CI guards for the PostgreSQL migration (#304, plan §2.2). Remove with sub-PR 8 once PG_PENDING is empty.
//   ratchet       print the PG_PENDING list; fail if it grew vs. the base branch (BASE_REF) or lists a missing file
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

function ratchet() {
  const current = parsePending(readFileSync(join(root, JEST), 'utf8'));
  if (!current) { console.log('PG_PENDING: no list in jest.config.js (empty/removed) - ok'); return 0; }
  console.log(`PG_PENDING (${current.length}):\n${current.map((p) => `  ${p}`).join('\n')}`);
  let fail = false;
  for (const p of current) if (!existsSync(join(root, 'apps/api', p))) { console.error(`::error::PG_PENDING lists a missing spec: ${p}`); fail = true; }
  const base = process.env.BASE_REF;
  let baseline = current;
  if (base) {
    // A failed fetch must fail the guard (never silently weaken the ratchet). NO_FETCH=1 is for local testing only.
    if (!process.env.NO_FETCH) execFileSync('git', ['fetch', '--no-tags', '--depth=1', 'origin', base], { cwd: root, stdio: 'inherit' });
    let baseSrc = null;
    try { baseSrc = execFileSync('git', ['show', `origin/${base}:${JEST}`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { /* file absent on base */ }
    const baseList = baseSrc && parsePending(baseSrc);
    if (baseList) baseline = baseList;
    else console.log(`base ${base} has no PG_PENDING list yet: this PR's list is the baseline`);
  }
  console.log(`PG_PENDING ratchet: ${current.length} now, ${baseline.length} on base${base ? ` (${base})` : ''}`);
  if (current.length > baseline.length) { console.error(`::error::PG_PENDING grew from ${baseline.length} to ${current.length}; pended specs must not be added`); fail = true; }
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
