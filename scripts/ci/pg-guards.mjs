#!/usr/bin/env node
// CI guards for the PostgreSQL migration (#304).
//   ratchet       (alias: no-ignore) fail if apps/api/jest.config.js ignores anything beyond jest's default ['/node_modules/'], or any trace of the old
//                 PG_PENDING list/machinery is back, or a spec is skipped/focused (it.skip, describe.only, xit, ...): every spec must run. BASE_REF is no longer used.
//   migrate-step  once a *PostgresBaseline* migration exists, fail unless ci.yml has an unconditional `npm run db:migrate` step
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const JEST = 'apps/api/jest.config.js';

const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? (f === 'node_modules' || f === 'dist' ? [] : walk(p)) : /\.(spec|e2e-spec)\.ts$/.test(f) ? [p] : [];
});
// it.skip, it.concurrent.only, it.each([...]).skip, it.each`...`.only, describe.skip.each(...), xit, fit ... (also .failing / .todo)
const SKIP = /\b(?:it|test|describe)(?:\.\w+)*(?:\((?:[^()\n]|\([^()\n]*\))*\)|`[^`\n]*`)?(?:\.\w+)*\.(?:skip|only|todo|failing)\b|\b(?:xit|xtest|xdescribe|fit|fdescribe)\s*\(/;
// jest flags that narrow or hide specs, in any package.json test script
const FLAGS = /(?:^|\s)(?:--testPathIgnorePatterns|--testPathPattern|--testPathPatterns|--selectProjects|--ignoreProjects|--testNamePattern|--findRelatedTests|--onlyChanged|--changedSince|--shard|--bail|--lastCommit|--onlyFailures|-t|-o|-b)(?=[\s=]|$)/;

function ratchet() {
  const fail = (m) => { console.error(`::error::${m}`); return 1; };
  const src = readFileSync(join(root, JEST), 'utf8');
  let bad = 0;
  if (/PG_PENDING/.test(src)) bad += fail(`${JEST} mentions PG_PENDING: the pending list was removed in #304 PR-G and must not return`);
  const cfg = createRequire(import.meta.url)(join(root, JEST));
  const ignore = cfg.testPathIgnorePatterns ?? ['/node_modules/'];
  if (JSON.stringify(ignore) !== JSON.stringify(['/node_modules/'])) bad += fail(`${JEST}: testPathIgnorePatterns must be exactly ['/node_modules/'] (got ${JSON.stringify(ignore)}); no spec may be ignored`);
  for (const k of ['projects', 'testPathIgnorePatterns', 'modulePathIgnorePatterns', 'testMatch', 'roots', 'testRegex']) {
    const allowed = k === 'testPathIgnorePatterns' || k === 'testRegex';
    if (k in cfg && !allowed) bad += fail(`${JEST}: option \`${k}\` can hide specs and is not allowed`);
  }
  if (cfg.testRegex !== '(test/.*\\.e2e-spec|src/.*\\.spec)\\.ts$') bad += fail(`${JEST}: testRegex changed (${cfg.testRegex}); it must keep matching every e2e-spec and spec`);
  for (const pj of ['package.json', 'apps/api/package.json']) {
    const scripts = JSON.parse(readFileSync(join(root, pj), 'utf8')).scripts ?? {};
    for (const [name, cmd] of Object.entries(scripts)) {
      if (/\bjest\b/.test(cmd) || /^test/.test(name)) if (FLAGS.test(` ${cmd}`)) bad += fail(`${pj} script "${name}" passes a jest selection/ignore flag: ${cmd}`);
    }
  }
  const specs = ['apps/api/test', 'apps/api/src'].flatMap((d) => walk(join(root, d)));
  for (const f of specs) if (SKIP.test(readFileSync(f, 'utf8'))) bad += fail(`${f.slice(root.length + 1)} skips or focuses a test (skip/only/todo/xit/fit)`);
  console.log(`no-ignore guard: ${specs.length} spec files scanned, jest ignores ${JSON.stringify(ignore)}`);
  return bad ? 1 : 0;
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
process.exit(cmd === 'ratchet' || cmd === 'no-ignore' ? ratchet() : cmd === 'migrate-step' ? migrateStep() : (console.error('usage: pg-guards.mjs ratchet|no-ignore|migrate-step'), 2));
