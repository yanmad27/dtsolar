/**
 * PM2 ecosystem for DT Energy (helio-hub).
 *
 * Deployment configuration only: this file does not deploy anything.
 * Secrets are NOT stored here. Each app reads its environment from an env
 * file on the server, referenced below via DT_ENV_FILE (default shown).
 * Never commit that env file.
 *
 * Usage on the server (after the release is built into place):
 *   pm2 start ecosystem.config.cjs --env production
 *
 * DATABASE MIGRATIONS
 *   Migrations are run ONCE per release, BEFORE `pm2 reload`, as a separate
 *   step (e.g. `npm run migration:run` against the production env file).
 *   They must NEVER run on cluster startup: with several API instances,
 *   concurrent startup migrations race each other. synchronize is off;
 *   migrations are the only schema truth.
 *
 * Processes
 *   dt-energy-web     Next.js (next start) on :3000, from apps/web
 *   dt-energy-api     NestJS compiled, :3001, cluster mode
 *   dt-energy-worker  BullMQ worker, fork mode, exactly 1 instance
 */

// CommonJS on purpose: the root package.json is "type": "module" and PM2 loads
// ecosystem files via require(). Start with: pm2 start ecosystem.config.cjs
const path = require('node:path');

const ROOT = __dirname;
// Env files live on the server, outside the source tree.
const ENV_FILE = process.env.DT_ENV_FILE || '/etc/dt-energy/.env';
// API cluster size: a number, or 'max' (one per CPU). Override per host.
const API_INSTANCES = process.env.API_INSTANCES || 'max';

module.exports = {
  apps: [
    {
      name: 'dt-energy-web',
      cwd: path.join(ROOT, 'apps/web'),
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3000',
      exec_mode: 'fork',
      instances: 1,
      env_file: ENV_FILE,
      env: {
        NODE_ENV: 'production',
        PORT: '3000',
      },
      max_memory_restart: '512M',
      autorestart: true,
      time: true,
    },
    {
      name: 'dt-energy-api',
      cwd: ROOT,
      script: 'apps/api/dist/main.js',
      exec_mode: 'cluster',
      instances: API_INSTANCES,
      env_file: ENV_FILE,
      env: {
        NODE_ENV: 'production',
        PORT: '3001',
      },
      // Cluster mode: socket.io needs sticky sessions OR websocket-only
      // transport plus a Redis adapter. Decide when the gateway is built.
      max_memory_restart: '768M',
      kill_timeout: 10000,
      listen_timeout: 15000,
      autorestart: true,
      time: true,
    },
    {
      name: 'dt-energy-worker',
      cwd: ROOT,
      script: 'apps/api/dist/worker.js',
      exec_mode: 'fork',
      instances: 1, // single BullMQ consumer process; do not scale without review
      env_file: ENV_FILE,
      env: {
        NODE_ENV: 'production',
      },
      max_memory_restart: '512M',
      kill_timeout: 15000, // let in-flight jobs finish on reload
      autorestart: true,
      time: true,
    },
  ],
};
