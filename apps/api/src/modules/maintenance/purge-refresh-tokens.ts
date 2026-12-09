import type { DataSource } from 'typeorm';
import type { PurgeRefreshTokensResult } from '../../queue/queue.constants';

/**
 * Purges only DEAD token families older than the retention window, tokens and family rows together:
 *  - family revoked before the cutoff, or
 *  - family never revoked but every token expired before the cutoff (nothing usable left).
 * Rotated/revoked tombstones of a family that still has a usable token are never touched:
 * they are what makes a replayed old token revoke the family (replay detection).
 */
export async function purgeRefreshTokens(ds: DataSource, retentionDays: number, now = new Date()): Promise<PurgeRefreshTokensResult> {
  if (!Number.isInteger(retentionDays) || retentionDays < 1) throw new Error('retentionDays must be a positive integer');
  const cutoff = new Date(now.getTime() - retentionDays * 86_400_000);
  const dead = `SELECT f.id FROM refresh_token_families f WHERE
    (f.revoked_at IS NOT NULL AND f.revoked_at < ?)
    OR (f.revoked_at IS NULL AND f.created_at < ? AND NOT EXISTS (SELECT 1 FROM refresh_tokens t WHERE t.family_id = f.id AND t.expires_at >= ?))`;
  return ds.transaction(async (m) => {
    const ids: { id: string }[] = await m.query(`${dead} FOR UPDATE`, [cutoff, cutoff, cutoff]);
    if (!ids.length) return { deleted: 0, families: 0, cutoff: cutoff.toISOString() };
    const list = ids.map((r) => r.id);
    const marks = list.map(() => '?').join(',');
    const t = await m.query(`DELETE FROM refresh_tokens WHERE family_id IN (${marks})`, list);
    const f = await m.query(`DELETE FROM refresh_token_families WHERE id IN (${marks})`, list);
    return { deleted: Number(t.affectedRows ?? 0), families: Number(f.affectedRows ?? 0), cutoff: cutoff.toISOString() };
  });
}
