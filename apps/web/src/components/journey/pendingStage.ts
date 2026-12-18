import type { SiteLifecycleStage } from '@dt/shared';

export interface CommittedStage { to: SiteLifecycleStage; enteredAt: string }
interface Entry extends CommittedStage { /** Idempotent: starts the save once; resolves true when it was saved. */ run: () => Promise<boolean> }

/** One-click advances not yet saved, or saving, by site. An entry leaves the registry only when its save has settled. */
const bySite = new Map<string, Entry>();

export const registerPendingStage = (siteId: string, e: Entry) => { bySite.set(siteId, e); };
export const unregisterPendingStage = (siteId: string, e: Entry) => { if (bySite.get(siteId) === e) bySite.delete(siteId); };

/**
 * Saves the site's pending one-click advance now (or awaits the save already in flight) and returns what was recorded, or null when there was
 * nothing pending / the save failed. Call before any other stage change on the same site so the two never race or double-post.
 */
export async function flushPendingStage(siteId: string): Promise<CommittedStage | null> {
  const e = bySite.get(siteId);
  if (!e) return null;
  return (await e.run()) ? { to: e.to, enteredAt: e.enteredAt } : null;
}
