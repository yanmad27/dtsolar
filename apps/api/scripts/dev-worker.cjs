// Dev worker: runs from the dist that `nest start --watch` (the API) compiles, so only ONE compiler
// writes dist. Waits for dist/worker.js, then restarts on every rebuild via plain `node --watch` (portable; watches the loaded module graph).
const { existsSync } = require('node:fs');
const { spawn } = require('node:child_process');
const path = require('node:path');

const dist = path.resolve(__dirname, '../dist');
const entry = path.join(dist, 'worker.js');
const timer = setInterval(() => {
  if (!existsSync(entry) || !existsSync(path.join(dist, 'main.js'))) return;
  clearInterval(timer);
  const child = spawn(process.execPath, ['--watch', entry], { stdio: 'inherit' });
  child.on('exit', (code) => process.exit(code ?? 0));
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s));
}, 500);
console.log('[dev-worker] waiting for dist/worker.js (built by the API watcher)...');
