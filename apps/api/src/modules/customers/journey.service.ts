import { Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { PermissionCode, SitePermission, SITE_LIFECYCLE_LABELS, type CustomerJourneyDto, type JourneyEventDto, type JourneyEventKind } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { appError } from '../../core/errors';
import { isDecimalId } from '../../core/validators';
import { Alert } from '../../database/entities/alert.entity';
import { Customer } from '../../database/entities/customer.entity';
import { CustomerActivity } from '../../database/entities/customer-activity.entity';
import { Site } from '../../database/entities/site.entity';
import { Ticket } from '../../database/entities/ticket.entity';
import { SiteStageHistory } from '../../database/entities/site-stage-history.entity';
import { buildStageDates, byEntered, loadActors } from '../sites/stage-history.service';
import { activityTitle } from './activities.service';

/** Per-source bounds: newest N of each are kept (older ones set `truncated`). */
export const JOURNEY_LIMITS = { alerts: 20, tickets: 20, activities: 100, stages: 200, historyRows: 2000 } as const;
// Same-instant tiebreak between kinds (then by numeric id): lifecycle facts before what happened after them.
const KIND_RANK: Record<JourneyEventKind, number> = { site_created: 0, stage_changed: 1, commissioned: 2, activity: 3, alert: 4, ticket: 5 };

@Injectable()
export class JourneyService {
  constructor(private readonly ds: DataSource) {}

  async get(u: AuthUser, customerId: string): Promise<CustomerJourneyDto> {
    const m = this.ds.manager;
    const org = u.organizationId;
    if (!isDecimalId(customerId) || !(await m.getRepository(Customer).exists({ where: { id: customerId, organizationId: org } }))) throw appError('NOT_FOUND', 'Không tìm thấy khách hàng');
    // Site-derived data (sites, stage history, alerts, tickets) is shown only to callers who may read sites.
    const sites = !u.permissions.includes(SitePermission.READ) ? [] : (await m.getRepository(Site).find({ where: { organizationId: org, customerId } })).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || Number(BigInt(a.id) - BigInt(b.id)));
    const siteIds = sites.map((s) => s.id);
    const siteName = new Map(sites.map((s) => [s.id, s.name]));
    const simSite = new Set(sites.filter((s) => s.telemetrySource !== 'vendor').map((s) => s.id));
    const sim = (siteId: string | null): { simulated: true } | object => (siteId && simSite.has(siteId) ? { simulated: true } : {});
    let truncated = false;

    // ONE history query (newest first, hard cap): feeds both the bounded event list and the per-stage dates.
    const allHist = siteIds.length ? await m.getRepository(SiteStageHistory).find({ where: { organizationId: org, siteId: In(siteIds) }, order: { enteredAt: 'DESC', id: 'DESC' }, take: JOURNEY_LIMITS.historyRows }) : [];
    const hist = allHist.slice(0, JOURNEY_LIMITS.stages);
    if (allHist.length > JOURNEY_LIMITS.stages) truncated = true;
    const histBySite = new Map<string, SiteStageHistory[]>(siteIds.map((i) => [i, []]));
    for (const h of allHist) histBySite.get(h.siteId)?.push(h);

    const acts = await m.getRepository(CustomerActivity).find({ where: { organizationId: org, customerId }, order: { occurredAt: 'DESC', id: 'DESC' }, take: JOURNEY_LIMITS.activities + 1 });
    if (acts.length > JOURNEY_LIMITS.activities) { truncated = true; acts.length = JOURNEY_LIMITS.activities; }

    const alerts = siteIds.length && u.permissions.includes(PermissionCode.ALERTS_READ)
      ? await m.getRepository(Alert).find({ where: { organizationId: org, siteId: In(siteIds) }, order: { detectedAt: 'DESC', id: 'DESC' }, take: JOURNEY_LIMITS.alerts + 1 }) : [];
    if (alerts.length > JOURNEY_LIMITS.alerts) { truncated = true; alerts.length = JOURNEY_LIMITS.alerts; }
    const tickets = siteIds.length && u.permissions.includes(PermissionCode.TICKETS_READ)
      ? await m.getRepository(Ticket).find({ where: { organizationId: org, siteId: In(siteIds) }, order: { createdAt: 'DESC', id: 'DESC' }, take: JOURNEY_LIMITS.tickets + 1 }) : [];
    if (tickets.length > JOURNEY_LIMITS.tickets) { truncated = true; tickets.length = JOURNEY_LIMITS.tickets; }

    const actors = await loadActors(m, org, [...hist.map((h) => h.createdBy), ...acts.map((a) => a.createdBy), ...tickets.map((t) => t.createdBy)]);
    const actor = (id: string | null) => (id ? actors.get(id) ?? null : null);
    const ev: JourneyEventDto[] = [];
    for (const s of sites) {
      ev.push({ key: `site_created:${s.id}`, kind: 'site_created', occurredAt: s.createdAt.toISOString(), siteId: s.id, title: `Tạo công trình ${s.name}`, detail: null, actor: actor(s.createdBy), source: 'system', ref: { siteId: s.id }, ...sim(s.id), meta: {} });
      if (s.commissioningDate) ev.push({ key: `commissioned:${s.id}`, kind: 'commissioned', occurredAt: `${s.commissioningDate}T00:00:00.000Z`, siteId: s.id, title: `Đưa vào vận hành ${s.name}`, detail: null, actor: null, source: 'system', ref: { siteId: s.id }, ...sim(s.id), meta: {} });
    }
    for (const h of hist) {
      const title = h.fromStage ? `Chuyển giai đoạn: ${SITE_LIFECYCLE_LABELS[h.fromStage]} → ${SITE_LIFECYCLE_LABELS[h.toStage]}` : `Bắt đầu giai đoạn ${SITE_LIFECYCLE_LABELS[h.toStage]}`;
      ev.push({ key: `stage:${h.id}`, kind: 'stage_changed', occurredAt: h.enteredAt.toISOString(), siteId: h.siteId, title: `${title} (${siteName.get(h.siteId) ?? ''})`, detail: h.note, actor: actor(h.createdBy), source: h.source, ref: { siteId: h.siteId, stageHistoryId: h.id }, meta: { fromStage: h.fromStage, toStage: h.toStage } });
    }
    for (const a of acts) ev.push({ key: `activity:${a.id}`, kind: 'activity', occurredAt: a.occurredAt.toISOString(), siteId: a.siteId, title: activityTitle(a), detail: a.note, actor: actor(a.createdBy), source: a.source, ref: { activityId: a.id, ...(a.siteId ? { siteId: a.siteId } : {}) }, meta: { activityType: a.type } });
    for (const a of alerts) ev.push({ key: `alert:${a.id}`, kind: 'alert', occurredAt: a.detectedAt.toISOString(), siteId: a.siteId, title: a.title, detail: a.description, actor: null, source: 'system', ref: { alertId: a.id, siteId: a.siteId }, ...sim(a.siteId), meta: { severity: a.severity, status: a.status } });
    for (const t of tickets) ev.push({ key: `ticket:${t.id}`, kind: 'ticket', occurredAt: t.createdAt.toISOString(), siteId: t.siteId, title: t.title, detail: t.code, actor: actor(t.createdBy), source: 'system', ref: { ticketId: t.id, siteId: t.siteId }, ...sim(t.siteId), meta: { severity: t.priority, status: t.status } });

    const idOf = (e: JourneyEventDto): bigint => BigInt(e.key.slice(e.key.indexOf(':') + 1));
    ev.sort((a, b) => (a.occurredAt < b.occurredAt ? -1 : a.occurredAt > b.occurredAt ? 1 : 0) || KIND_RANK[a.kind] - KIND_RANK[b.kind] || (idOf(a) < idOf(b) ? -1 : idOf(a) > idOf(b) ? 1 : 0));
    return {
      customerId,
      sites: sites.map((s) => ({ id: s.id, code: s.code, name: s.name, lifecycleStage: s.lifecycleStage, stageDates: buildStageDates(s, (histBySite.get(s.id) ?? []).sort(byEntered)), commissioningDate: s.commissioningDate, isDraft: s.status === 'ban_nhap', telemetrySource: s.telemetrySource, projectPath: `/projects/${s.id}` })),
      events: ev, truncated,
    };
  }
}
