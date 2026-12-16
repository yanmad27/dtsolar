import type { DataSource } from 'typeorm';

export const LOGS_QUEUE = 'logs';
export const JOB_LOGS_PURGE = 'logs.purge';
export const PURGE_CHUNK = 5000;

/** Deletes rows older than the cutoff in chunks until none remain. Idempotent. */
export async function purgeAppLogs(ds: DataSource, cutoff: Date, chunk = PURGE_CHUNK): Promise<{ deleted: number; chunks: number }> {
  let deleted = 0;
  let chunks = 0;
  for (;;) {
    // PG has no DELETE ... LIMIT: bound each batch by primary key in a subquery. TypeORM's pg driver returns [rows, rowCount] for DELETE.
    const res = (await ds.query('DELETE FROM app_logs WHERE id = ANY(ARRAY(SELECT id FROM app_logs WHERE ts < $1 LIMIT $2))', [cutoff, chunk])) as [unknown, number];
    const n = res[1] ?? 0;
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
      `UPDATE support_reports SET client_events = NULL, server_trace = NULL, summary = NULL, description = $1
       WHERE id = ANY(ARRAY(
         SELECT id FROM support_reports
         WHERE created_at < $2 AND status IN ('created', 'failed')
           AND (client_events IS NOT NULL OR server_trace IS NOT NULL OR summary IS NOT NULL OR description <> $1)
         LIMIT $3))
         -- Repeated on purpose: under READ COMMITTED PG re-checks only the outer quals on a row another tx changed (e.g. a failed report
         -- requeued by the support sweep), while MySQL re-checked the whole predicate. Keep identical to the inner WHERE.
         AND created_at < $2 AND status IN ('created', 'failed')
         AND (client_events IS NOT NULL OR server_trace IS NOT NULL OR summary IS NOT NULL OR description <> $1)`,
      [REPORT_PURGED_PLACEHOLDER, cutoff, chunk],
    )) as [unknown, number];
    const n = res[1] ?? 0;
    if (n === 0) break;
    cleared += n;
    chunks++;
  }
  return { cleared, chunks };
}
