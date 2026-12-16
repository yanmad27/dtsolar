import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  JOURNEY_SUGGESTIONS_DEFAULT_LIMIT, JOURNEY_SUGGESTIONS_MAX_LIMIT,
  type CustomerActivityType, type JourneySuggestionsResponse, type SiteConnectionStatus, type SiteLifecycleStage,
} from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { Clock } from '../../core/clock';
import { appError } from '../../core/errors';
import { isDecimalId } from '../../core/validators';
import { computeSuggestions, type RuleActivity, type RuleCustomer, type RuleSite, type RuleTicket } from './journey-suggestions.rules';

const ph = (n: number): string => Array(n).fill('?').join(', ');
const str = (v: unknown): string => String(v);

/** Derives lifecycle suggestions and reminders on request: a fixed number of set-based reads, no writes. Rules live in `journey-suggestions.rules.ts`. */
@Injectable()
export class JourneySuggestionsService {
  constructor(private readonly ds: DataSource, private readonly clock: Clock) {}

  async list(u: AuthUser, q: { customerId?: string; siteId?: string; limit?: string | number }): Promise<JourneySuggestionsResponse> {
    const org = u.organizationId;
    if ([q.customerId, q.siteId, q.limit].some((v) => v !== undefined && typeof v !== 'string' && typeof v !== 'number')) throw appError('VALIDATION', 'Tham số truy vấn không hợp lệ');
    const limit = this.parseLimit(q.limit);
    const q1 = (sql: string, args: unknown[]) => this.ds.query(sql, args) as Promise<Record<string, unknown>[]>;

    let customerFilter: string | undefined;
    let siteFilter: string | undefined;
    if (q.siteId !== undefined) {
      const [s] = isDecimalId(q.siteId) ? await q1('SELECT `customer_id` FROM `sites` WHERE `organization_id` = ? AND `id` = ? AND `deleted_at` IS NULL', [org, q.siteId]) : [];
      if (!s) throw appError('NOT_FOUND', 'Không tìm thấy công trình');
      siteFilter = q.siteId; customerFilter = str(s.customer_id);
      if (q.customerId !== undefined && q.customerId !== customerFilter) throw appError('NOT_FOUND', 'Không tìm thấy công trình');
    } else if (q.customerId !== undefined) {
      if (!isDecimalId(q.customerId) || !(await q1('SELECT 1 FROM `customers` WHERE `organization_id` = ? AND `id` = ? AND `deleted_at` IS NULL', [org, q.customerId])).length) throw appError('NOT_FOUND', 'Không tìm thấy khách hàng');
      customerFilter = q.customerId;
    }

    const now = await this.clock.now(org);
    const wallNow = new Date();
    const cw = customerFilter ? ' AND `customer_id` = ?' : '';
    const ca = customerFilter ? [customerFilter] : [];

    // 1. every site in scope (all sites of the customer when filtering: "exactly one site" needs the full set).
    const siteRows = await q1(`SELECT id, customer_id, name, lifecycle_stage, status, created_at, telemetry_source, connection_status FROM \`sites\` WHERE \`organization_id\` = ? AND \`deleted_at\` IS NULL${cw}`, [org, ...ca]);
    const sites: RuleSite[] = siteRows.map((r) => ({
      id: str(r.id), name: String(r.name), customerId: str(r.customer_id), lifecycleStage: r.lifecycle_stage as SiteLifecycleStage, isDraft: r.status === 'ban_nhap',
      createdAt: r.created_at as Date, telemetrySource: r.telemetry_source as 'simulated' | 'vendor', connectionStatus: r.connection_status as SiteConnectionStatus,
    }));
    const siteIds = sites.filter((s) => !s.isDraft).map((s) => s.id);
    const customerIds = [...new Set(sites.filter((s) => !s.isDraft).map((s) => s.customerId))];
    const empty = { items: [], total: 0 };
    if (!siteIds.length) return empty;

    // 2. customers
    const customers = new Map<string, RuleCustomer>((await q1(`SELECT id, name, code, created_at FROM \`customers\` WHERE \`organization_id\` = ? AND \`deleted_at\` IS NULL AND \`id\` IN (${ph(customerIds.length)})`, [org, ...customerIds]))
      .map((r) => [str(r.id), { id: str(r.id), name: String(r.name), code: String(r.code), createdAt: r.created_at as Date }]));

    // 3. entry time of each site's CURRENT stage: latest history row per (site, stage), matched to the current stage below.
    const stageEnteredAt = new Map<string, Date>();
    const cur = new Map(sites.map((s) => [s.id, s.lifecycleStage]));
    for (const r of await q1(`SELECT site_id, to_stage, MAX(entered_at) AS entered_at FROM \`site_stage_history\` WHERE \`organization_id\` = ? AND \`deleted_at\` IS NULL AND \`site_id\` IN (${ph(siteIds.length)}) GROUP BY site_id, to_stage`, [org, ...siteIds])) {
      if (cur.get(str(r.site_id)) === r.to_stage) stageEnteredAt.set(str(r.site_id), r.entered_at as Date);
    }

    // 4. latest activity per customer and per site (window functions; one pass over the customers' activities, index org+customer+occurred).
    const latestActivityBySite = new Map<string, RuleActivity>();
    const latestActivityByCustomer = new Map<string, RuleActivity>();
    const acts = await q1(`SELECT customer_id, site_id, type, occurred_at, rc, rs FROM (SELECT customer_id, site_id, type, occurred_at,
      ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY occurred_at DESC, id DESC) AS rc, ROW_NUMBER() OVER (PARTITION BY site_id ORDER BY occurred_at DESC, id DESC) AS rs
      FROM \`customer_activities\` WHERE \`organization_id\` = ? AND \`deleted_at\` IS NULL AND \`customer_id\` IN (${ph(customerIds.length)})) t WHERE rc = 1 OR (site_id IS NOT NULL AND rs = 1)`, [org, ...customerIds]);
    for (const r of acts) {
      const a: RuleActivity = { type: r.type as CustomerActivityType, occurredAt: r.occurred_at as Date };
      if (Number(r.rc) === 1) latestActivityByCustomer.set(str(r.customer_id), a);
      if (r.site_id != null && Number(r.rs) === 1) latestActivityBySite.set(str(r.site_id), a);
    }

    // 5. newest open ticket per site (+ count).
    const openTicketBySite = new Map<string, RuleTicket & { count: number }>();
    const vanHanh = sites.filter((s) => !s.isDraft && s.lifecycleStage === 'van_hanh').map((s) => s.id);
    if (vanHanh.length) {
      for (const r of await q1(`SELECT site_id, code, title, created_at, n FROM (SELECT site_id, code, title, created_at, ROW_NUMBER() OVER (PARTITION BY site_id ORDER BY created_at DESC, id DESC) AS rn,
        COUNT(*) OVER (PARTITION BY site_id) AS n FROM \`tickets\` WHERE \`organization_id\` = ? AND \`deleted_at\` IS NULL AND \`status\` <> 'hoan_thanh' AND \`site_id\` IN (${ph(vanHanh.length)})) t WHERE rn = 1`, [org, ...vanHanh])) {
        openTicketBySite.set(str(r.site_id), { code: String(r.code), title: String(r.title), createdAt: r.created_at as Date, count: Number(r.n) });
      }
    }

    // 6./7. live data: only lap_dat sites can move to van_hanh. Simulated: newest telemetry sample; vendor: connection row.
    const latestSampleBySite = new Map<string, Date>();
    const vendorBySite = new Map<string, { status: string; lastSampleAt: Date | null }>();
    const lap = sites.filter((s) => !s.isDraft && s.lifecycleStage === 'lap_dat');
    const simIds = lap.filter((s) => s.telemetrySource !== 'vendor').map((s) => s.id);
    const venIds = lap.filter((s) => s.telemetrySource === 'vendor').map((s) => s.id);
    if (simIds.length) for (const r of await q1(`SELECT site_id, MAX(recorded_at) AS t FROM \`telemetry_samples\` WHERE \`organization_id\` = ? AND \`site_id\` IN (${ph(simIds.length)}) GROUP BY site_id`, [org, ...simIds])) latestSampleBySite.set(str(r.site_id), r.t as Date);
    if (venIds.length) for (const r of await q1(`SELECT site_id, status, last_sample_at FROM \`vendor_connections\` WHERE \`organization_id\` = ? AND \`deleted_at\` IS NULL AND \`site_id\` IN (${ph(venIds.length)})`, [org, ...venIds])) vendorBySite.set(str(r.site_id), { status: String(r.status), lastSampleAt: (r.last_sample_at as Date | null) ?? null });

    const all = computeSuggestions({
      now, wallNow, customers, sites, stageEnteredAt, latestActivityBySite, latestActivityByCustomer, openTicketBySite, latestSampleBySite, vendorBySite,
      candidateSiteIds: siteFilter ? new Set([siteFilter]) : undefined,
      candidateCustomerIds: customerFilter ? new Set([customerFilter]) : undefined,
    });
    return { items: all.slice(0, limit), total: all.length };
  }

  private parseLimit(v: string | number | undefined): number {
    if (v === undefined || v === '') return JOURNEY_SUGGESTIONS_DEFAULT_LIMIT;
    const n = typeof v === 'number' ? v : /^\d+$/.test(v) ? Number(v) : NaN;
    if (!Number.isInteger(n) || n < 1) throw appError('VALIDATION', 'limit phải là số nguyên dương');
    return Math.min(n, JOURNEY_SUGGESTIONS_MAX_LIMIT);
  }
}
