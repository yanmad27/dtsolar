// Dev worker: runs from the dist that `nest start --watch` (the API) compiles, so only ONE compiler
// writes dist. Waits for dist/worker.js, then restarts on every rebuild via plain `node --watch` (portable; watches the loaded module graph).
const { existsSync, readdirSync, statSync } = require('node:fs');
const { spawn } = require('node:child_process');
const path = require('node:path');

const dist = path.resolve(__dirname, '../dist');
const entry = path.join(dist, 'worker.js');
// `nest start --watch` wipes dist (deleteOutDir) and tsc emits file by file. Starting on a stale or half-emitted dist
// crashes with MODULE_NOT_FOUND, and `node --watch` never recovers from a file it never loaded. So wait until the entry
// was written AFTER this script started and nothing under dist changed for QUIET_MS.
const startedAt = Date.now();
const QUIET_MS = 1500;
function newestMtime(dir) {
  let max = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    max = Math.max(max, e.isDirectory() ? newestMtime(p) : statSync(p).mtimeMs);
  }
  return max;
}
const timer = setInterval(() => {
  try {
    if (!existsSync(entry) || !existsSync(path.join(dist, 'main.js'))) return;
    if (statSync(entry).mtimeMs < startedAt - 1000) return; // stale dist from a previous run
    if (Date.now() - newestMtime(dist) < QUIET_MS) return; // compiler still writing
  } catch { return; } // dist being deleted/rewritten under us
  clearInterval(timer);
  const child = spawn(process.execPath, ['--watch', entry], { stdio: 'inherit' });
  child.on('exit', (code) => process.exit(code ?? 0));
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s));
}, 500);
console.log('[dev-worker] waiting for dist/worker.js (built by the API watcher)...');
