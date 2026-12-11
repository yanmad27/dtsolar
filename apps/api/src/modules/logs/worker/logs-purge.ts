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

export const REPORT_PURGE_CHUNK = 500;
export const REPORT_PURGED_PLACEHOLDER = '[đã xoá theo chính sách lưu trữ]';

/**
 * Clears the bulky / user-data fields of terminal (created, failed) support reports older than the cutoff.
 * Metadata, GitHub link and trace id are kept. The WHERE excludes already-cleared rows, so reruns are no-ops.
 */
export async function purgeSupportReports(ds: DataSource, cutoff: Date, chunk = REPORT_PURGE_CHUNK): Promise<{ cleared: number; chunks: number }> {
  let cleared = 0;
  let chunks = 0;
  for (;;) {
    const res = (await ds.query(
      `UPDATE support_reports SET client_events = NULL, server_trace = NULL, summary = NULL, description = ?
       WHERE created_at < ? AND status IN ('created', 'failed')
         AND (client_events IS NOT NULL OR server_trace IS NOT NULL OR summary IS NOT NULL OR description <> ?)
       LIMIT ?`,
      [REPORT_PURGED_PLACEHOLDER, cutoff, REPORT_PURGED_PLACEHOLDER, chunk],
    )) as { affectedRows?: number; changedRows?: number };
    const n = res.affectedRows ?? 0;
    if (n === 0) break;
    cleared += n;
    chunks++;
  }
  return { cleared, chunks };
}
