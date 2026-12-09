import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Clock } from '../../core/clock';
import { DemoScreenSummary } from '../../database/entities/demo-screen-summary.entity';
import { addDays, localDateOf, localDayStart } from '../telemetry/time';

/** The default 7-day window "7 ngày qua": the 7 VN days ending on `now`'s VN day, as `[from, to)` UTC instants. */
export function w7Window(now: Date): { from: Date; to: Date } {
  const today = localDateOf(now);
  return { from: localDayStart(addDays(today, -6)), to: localDayStart(addDays(today, 1)) };
}

/**
 * Authored per-screen figures (R2) for demo orgs. Callers decide whether the requested window is the default one
 * (`isDefaultW7Window`) before using a value; orgs without `demo_now` never have a default window.
 */
@Injectable()
export class DemoSummariesService {
  private readonly log = new Logger(DemoSummariesService.name);
  constructor(@InjectRepository(DemoScreenSummary) private readonly repo: Repository<DemoScreenSummary>, private readonly clock: Clock) {}

  /** The parsed JSON value or null (also null when a string value is not valid JSON). Always scoped by `organizationId`. */
  async find<T = unknown>(organizationId: string, screen: string, metricKey: string, scopeKey: string, rangeKey: string): Promise<T | null> {
    const row = await this.repo.findOne({ where: { organizationId, screen, metricKey, scopeKey, rangeKey } });
    if (!row) return null;
    if (typeof row.value !== 'string') return row.value as T;
    try { return JSON.parse(row.value) as T; } catch { // a JSON scalar string is hydrated as a plain string: not parseable = absent
      this.log.warn(`Ignoring unparseable demo summary ${screen}/${metricKey} (org ${organizationId}, scope ${scopeKey}, range ${rangeKey})`);
      return null;
    }
  }

  /** True when `[from, to)` equals the org's W7 window; false for orgs without `demo_now`. */
  async isDefaultW7Window(organizationId: string, from: Date, to: Date): Promise<boolean> {
    const demo = await this.clock.demoNow(organizationId);
    if (!demo) return false;
    const w = w7Window(demo);
    return w.from.getTime() === from.getTime() && w.to.getTime() === to.getTime();
  }
}
