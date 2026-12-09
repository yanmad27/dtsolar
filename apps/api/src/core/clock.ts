import { Injectable, Optional } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

/** Per-org "now" reader: pass the transaction's manager when called inside one (no second pool connection). */
export type OrgClock = (m?: EntityManager) => Promise<Date>;

/**
 * Business clock (injectable so tests never depend on wall-clock or time of day).
 * `now(organizationId)` is the org's "now": `organizations.demo_now` (fixed, UTC) when set, else real time.
 * Without an organization (system code) it is real time. The frozen value never advances.
 * Business time only: throttles/cooldowns/token expiry use the wall clock.
 */
@Injectable()
export class Clock {
  constructor(@Optional() private readonly ds?: DataSource) {}

  /** `m`: run the lookup on the caller's transaction connection (calling this inside a transaction without it needs a second pool connection). */
  async now(organizationId?: string, m?: EntityManager): Promise<Date> { return (await this.demoNow(organizationId, m)) ?? new Date(); }

  /** The org's frozen instant or null (real time). */
  async demoNow(organizationId?: string, m?: EntityManager): Promise<Date | null> {
    const runner = m ?? this.ds;
    if (!organizationId || !runner || !/^\d+$/.test(organizationId)) return null;
    const rows = await runner.query("SELECT DATE_FORMAT(`demo_now`, '%Y-%m-%dT%H:%i:%s.000Z') AS d FROM `organizations` WHERE `id` = ? LIMIT 1", [organizationId]);
    return rows[0]?.d ? new Date(rows[0].d) : null;
  }
}

/**
 * A reader for one org that looks `demo_now` up ONCE (first call) and reuses it: for a job/batch. Null (real time) is cached
 * too, but real time itself is computed fresh on every call. Works with test stubs that only define `now`.
 */
export function orgClock(clock: Clock, organizationId: string): OrgClock {
  if (typeof clock.demoNow !== 'function') return async (m) => clock.now(organizationId, m);
  let frozen: Date | null | undefined;
  return async (m) => {
    if (frozen === undefined) frozen = await clock.demoNow(organizationId, m);
    return frozen ?? new Date();
  };
}
