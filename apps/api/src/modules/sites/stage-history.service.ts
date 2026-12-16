import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { CustomerActivityPermission, SITE_LIFECYCLE_STAGES, type StageChangeActivityInput, type SiteStageTransitionWithActivityInput, type SiteLifecycleStage, type SiteStageDates, type SiteStageHistoryDto, type StageHistorySource } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { Clock } from '../../core/clock';
import { appError } from '../../core/errors';
import { isDecimalId } from '../../core/validators';
import { CustomerActivity } from '../../database/entities/customer-activity.entity';
import { Site } from '../../database/entities/site.entity';
import { SiteStageHistory } from '../../database/entities/site-stage-history.entity';
import { User } from '../../database/entities/user.entity';
import { lockOwned } from '../../database/lock-owned';

const NO_SITE = 'Không tìm thấy công trình';

export type Actor = { id: string; fullName: string };

/** id → {id, fullName} for users of one organization (soft-deleted users included: history keeps their name). */
export async function loadActors(m: EntityManager, organizationId: string, ids: (string | null)[]): Promise<Map<string, Actor>> {
  const uniq = [...new Set(ids.filter((i): i is string => !!i))];
  if (!uniq.length) return new Map();
  const rows = await m.getRepository(User).find({ where: { organizationId, id: In(uniq) }, withDeleted: true, select: { id: true, fullName: true } });
  return new Map(rows.map((r) => [r.id, { id: r.id, fullName: r.fullName }]));
}

export const toStageHistoryDto = (r: SiteStageHistory, actors: Map<string, Actor>): SiteStageHistoryDto => ({
  id: r.id, siteId: r.siteId, fromStage: r.fromStage, toStage: r.toStage, enteredAt: r.enteredAt.toISOString(), note: r.note, source: r.source,
  actor: r.createdBy ? actors.get(r.createdBy) ?? null : null, createdAt: r.createdAt.toISOString(),
});

/** Deterministic order: (entered_at, id). */
export const byEntered = (a: SiteStageHistory, b: SiteStageHistory): number =>
  a.enteredAt.getTime() - b.enteredAt.getTime() || (BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0);

/**
 * Per-stage dates of a site from its history (latest entry per stage). Unknown stages stay null. With no entry for the CURRENT stage only,
 * that stage gets `site.createdAt` flagged `estimated: true`; other stages are never filled.
 */
export function buildStageDates(site: Pick<Site, 'lifecycleStage' | 'createdAt'>, history: SiteStageHistory[]): SiteStageDates {
  const out = Object.fromEntries(SITE_LIFECYCLE_STAGES.map((s) => [s, null])) as SiteStageDates;
  for (const h of [...history].sort(byEntered)) out[h.toStage] = { enteredAt: h.enteredAt.toISOString(), estimated: false };
  if (!out[site.lifecycleStage]) out[site.lifecycleStage] = { enteredAt: site.createdAt.toISOString(), estimated: true };
  return out;
}

@Injectable()
export class StageHistoryService {
  constructor(private readonly ds: DataSource, private readonly clock: Clock) {}

  /** Inserts one history row; call inside the transaction that holds the site row lock. */
  async record(m: EntityManager, u: Pick<AuthUser, 'organizationId' | 'userId'>, siteId: string, from: SiteLifecycleStage | null, to: SiteLifecycleStage, enteredAt: Date, note: string | null, source: StageHistorySource = 'manual'): Promise<SiteStageHistory> {
    return m.save(m.create(SiteStageHistory, { organizationId: u.organizationId, createdBy: u.userId, updatedBy: u.userId, siteId, fromStage: from, toStage: to, enteredAt, note, source }));
  }

  /** Latest history `entered_at` of a site (null = no history). */
  async latestEntered(m: EntityManager, organizationId: string, siteId: string): Promise<Date | null> {
    const [row] = (await m.query('SELECT MAX(`entered_at`) AS latest FROM `site_stage_history` WHERE `organization_id` = ? AND `site_id` = ? AND `deleted_at` IS NULL', [organizationId, siteId])) as { latest: Date | null }[];
    return row?.latest ? new Date(row.latest) : null;
  }

  /**
   * Entry time of the next stage change of a site (call under the site row lock). Explicit `enteredAt` must be >= the site's latest history
   * entry (ties allowed, future allowed) so stage order and date order never disagree (400). Without one: org now, but never before the latest entry.
   */
  async nextEnteredAt(m: EntityManager, u: Pick<AuthUser, 'organizationId'>, siteId: string, explicit: Date | null): Promise<Date> {
    const latest = await this.latestEntered(m, u.organizationId, siteId);
    if (explicit) {
      if (latest && explicit.getTime() < latest.getTime()) throw appError('VALIDATION', `Thời điểm chuyển giai đoạn không được sớm hơn lần chuyển gần nhất (${latest.toISOString()})`);
      return explicit;
    }
    const now = await this.clock.now(u.organizationId, m);
    return latest && latest.getTime() > now.getTime() ? latest : now;
  }

  /**
   * Transition core: for a site row ALREADY locked by the caller's transaction. Same stage → 409; sets `sites.lifecycle_stage`, inserts the
   * history row (`from` is the real previous stage) and, with `activity`, one customer activity (siteId, occurredAt = entered time).
   */
  async applyTransition(m: EntityManager, u: AuthUser, site: Site, toStage: SiteLifecycleStage, at: Date | null, note: string | null, activity?: StageChangeActivityInput | null): Promise<SiteStageHistory> {
    if (site.lifecycleStage === toStage) throw appError('CONFLICT', 'Công trình đã ở giai đoạn này');
    if (activity && !site.customerId) throw appError('VALIDATION', 'Công trình chưa có khách hàng để ghi hoạt động');
    const entered = await this.nextEnteredAt(m, u, site.id, at);
    const hist = await this.record(m, u, site.id, site.lifecycleStage, toStage, entered, note);
    await m.update(Site, { id: site.id, organizationId: u.organizationId }, { lifecycleStage: toStage, updatedBy: u.userId });
    if (activity && site.customerId) {
      await m.save(m.create(CustomerActivity, {
        organizationId: u.organizationId, createdBy: u.userId, updatedBy: u.userId, customerId: site.customerId, siteId: site.id,
        type: activity.type, occurredAt: entered, note: activity.note ?? note, source: 'manual',
      }));
    }
    return hist;
  }

  /** `activity` needs `customers:activity_write` on top of the route permission; never silently dropped (403). */
  assertActivityAllowed(u: Pick<AuthUser, 'permissions'>, activity: unknown): void {
    if (activity && !u.permissions.includes(CustomerActivityPermission.WRITE)) throw appError('FORBIDDEN');
  }

  /** Updates `sites.lifecycle_stage` and inserts the history row (+ optional activity) in ONE transaction, under the site row lock. */
  async transition(u: AuthUser, siteId: string, input: SiteStageTransitionWithActivityInput): Promise<SiteStageHistoryDto> {
    this.assertActivityAllowed(u, input.activity);
    const at = input.enteredAt ? new Date(input.enteredAt) : null;
    if (at && Number.isNaN(at.getTime())) throw appError('VALIDATION', 'Thời điểm không hợp lệ');
    const row = await this.ds.transaction(async (m) => {
      const site = await lockOwned(m, Site, siteId, u.organizationId, NO_SITE);
      return this.applyTransition(m, u, site, input.toStage, at, input.note ?? null, input.activity);
    });
    return toStageHistoryDto(row, await loadActors(this.ds.manager, u.organizationId, [row.createdBy]));
  }

  async list(u: AuthUser, siteId: string): Promise<SiteStageHistoryDto[]> {
    if (!isDecimalId(siteId) || !(await this.ds.getRepository(Site).exists({ where: { id: siteId, organizationId: u.organizationId } }))) throw appError('NOT_FOUND', NO_SITE);
    const rows = (await this.ds.getRepository(SiteStageHistory).find({ where: { organizationId: u.organizationId, siteId } })).sort(byEntered);
    const actors = await loadActors(this.ds.manager, u.organizationId, rows.map((r) => r.createdBy));
    return rows.map((r) => toStageHistoryDto(r, actors));
  }

  /** History rows of many sites of one org (already-owned site ids). */
  async rowsOf(m: EntityManager, organizationId: string, siteIds: string[]): Promise<Map<string, SiteStageHistory[]>> {
    const out = new Map<string, SiteStageHistory[]>(siteIds.map((i) => [i, []]));
    if (!siteIds.length) return out;
    for (const r of await m.getRepository(SiteStageHistory).find({ where: { organizationId, siteId: In(siteIds) } })) out.get(r.siteId)?.push(r);
    for (const list of out.values()) list.sort(byEntered);
    return out;
  }
}
