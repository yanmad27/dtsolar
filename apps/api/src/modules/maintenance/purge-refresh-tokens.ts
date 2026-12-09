import type { DataSource } from 'typeorm';
import type { PurgeRefreshTokensResult } from '../../queue/queue.constants';

/** Deletes refresh tokens that expired, or were revoked, more than `retentionDays` ago. */
export async function purgeRefreshTokens(ds: DataSource, retentionDays: number, now = new Date()): Promise<PurgeRefreshTokensResult> {
  if (!Number.isInteger(retentionDays) || retentionDays < 1) throw new Error('retentionDays must be a positive integer');
  const cutoff = new Date(now.getTime() - retentionDays * 86_400_000);
  const res = await ds.query(
    'DELETE FROM refresh_tokens WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)',
    [cutoff, cutoff],
  );
  return { deleted: Number(res.affectedRows ?? 0), cutoff: cutoff.toISOString() };
}
