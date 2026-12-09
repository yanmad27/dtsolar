import { Injectable, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';

/**
 * Business clock (injectable so tests never depend on wall-clock or time of day).
 * `now(organizationId)` is the org's "now": `organizations.demo_now` (fixed, UTC) when set, else real time.
 * Without an organization (system code) it is real time. The frozen value never advances.
 */
@Injectable()
export class Clock {
  constructor(@Optional() private readonly ds?: DataSource) {}

  async now(organizationId?: string): Promise<Date> { return (await this.demoNow(organizationId)) ?? new Date(); }

  private async demoNow(organizationId?: string): Promise<Date | null> {
    if (!organizationId || !this.ds || !/^\d+$/.test(organizationId)) return null;
    const rows = await this.ds.query("SELECT DATE_FORMAT(`demo_now`, '%Y-%m-%dT%H:%i:%s.000Z') AS d FROM `organizations` WHERE `id` = ? LIMIT 1", [organizationId]);
    return rows[0]?.d ? new Date(rows[0].d) : null;
  }
}
