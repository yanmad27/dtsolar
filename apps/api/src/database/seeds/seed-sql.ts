import type { DataSource } from 'typeorm';

/**
 * Raw statement that assigns `updated_at` explicitly and must keep that value even when it equals the stored one (MySQL kept it; the
 * `set_updated_at()` trigger would bump it). Runs in a transaction after the transaction-local `app.keep_updated_at = on` opt-out: no DDL, no
 * table lock, the setting vanishes at commit/rollback. Seed use only.
 */
export async function keepUpdatedAt(ds: DataSource, sql: string, params: unknown[]): Promise<void> {
  await ds.transaction(async (m) => {
    await m.query("SELECT set_config('app.keep_updated_at', 'on', true)");
    await m.query(sql, params);
  });
}
