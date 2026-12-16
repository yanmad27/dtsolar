import { basename } from 'node:path';

/** Service role from the entry script (`dist/worker.js`, `src/worker.ts`, ...); anything else is the API. */
export const roleOf = (entry: string | undefined): 'api' | 'worker' =>
  basename(entry ?? '').replace(/\.[cm]?[jt]s$/, '') === 'worker' ? 'worker' : 'api';
