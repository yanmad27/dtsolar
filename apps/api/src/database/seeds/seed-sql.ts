import type { DataSource } from 'typeorm';
import { quoteId } from '../../core/sql';

/**
 * Raw UPDATE that must leave `updated_at` untouched. MySQL's `updated_at = updated_at` suppressed ON UPDATE CURRENT_TIMESTAMP; the
 * PostgreSQL `set_updated_at` trigger bumps whenever NEW.updated_at equals OLD.updated_at, so the trigger is disabled for the statement
 * (transactional DDL: rolled back with the statement on failure). Seed use only, `table` is trusted.
 */
export async function updateKeepingUpdatedAt(ds: DataSource, table: string, sql: string, params: unknown[]): Promise<void> {
  const trg = quoteId(`trg_${table}_updated_at`);
  await ds.transaction(async (m) => {
    await m.query(`ALTER TABLE ${quoteId(table)} DISABLE TRIGGER ${trg}`);
    await m.query(sql, params);
    await m.query(`ALTER TABLE ${quoteId(table)} ENABLE TRIGGER ${trg}`);
  });
}
