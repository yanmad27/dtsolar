import type { DataSource } from 'typeorm';

export const LOGS_QUEUE = 'logs';
export const JOB_LOGS_PURGE = 'logs.purge';
export const PURGE_CHUNK = 5000;

/** Deletes rows older than the cutoff in chunks until none remain. Idempotent. */
export async function purgeAppLogs(ds: DataSource, cutoff: Date, chunk = PURGE_CHUNK): Promise<{ deleted: number; chunks: number }> {
  let deleted = 0;
  let chunks = 0;
  for (;;) {
    const res = (await ds.query('DELETE FROM app_logs WHERE ts < ? LIMIT ?', [cutoff, chunk])) as { affectedRows?: number };
    const n = res.affectedRows ?? 0;
    if (n === 0) break;
    deleted += n;
    chunks++;
  }
  return { deleted, chunks };
}
