// Fixture tests for check-migration-timestamps.mjs. Run: npm run test:tools
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const script = new URL('./check-migration-timestamps.mjs', import.meta.url).pathname;
const make = (files) => {
  const d = mkdtempSync(join(tmpdir(), 'mig-'));
  for (const f of files) writeFileSync(join(d, f), '');
  mkdirSync(join(d, 'helpers'));
  writeFileSync(join(d, 'helpers', '1-Ignored.ts'), '');
  return d;
};
const run = (...a) => spawnSync('node', [script, ...a], { encoding: 'utf8' });

test('duplicate timestamp fails and names both files', () => {
  const d = make(['100-A.ts', '100-B.ts', '200-C.ts']);
  const r = run('--dir', d);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /100-A\.ts, 100-B\.ts/);
});

test('subdirectories, .d.ts and non-migration files are ignored', () => {
  const d = make(['100-A.ts', '100-A.d.ts', 'README.md']);
  assert.equal(run('--dir', d).status, 0);
});

test('new migration not greater than base max fails', () => {
  const base = make(['100-A.ts', '300-B.ts']);
  const head = make(['100-A.ts', '300-B.ts', '250-New.ts']);
  const r = run('--dir', head, '--base-dir', base);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /250-New\.ts/);
});

test('new migration equal to base max fails (as a duplicate)', () => {
  const base = make(['300-B.ts']);
  const head = make(['300-B.ts', '300-New.ts']);
  assert.equal(run('--dir', head, '--base-dir', base).status, 1);
});

test('new migration greater than base max passes; comparison is numeric', () => {
  const base = make(['999-A.ts']);
  const head = make(['999-A.ts', '1000-New.ts']);
  assert.equal(run('--dir', head, '--base-dir', base).status, 0);
});

test('without a base, an out-of-order migration is not checked', () => {
  const head = make(['100-A.ts', '50-Old.ts']);
  assert.equal(run('--dir', head).status, 0);
});

test('real tree passes', () => {
  assert.equal(run().status, 0);
});
