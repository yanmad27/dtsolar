import {
  ACTIVITY_STAGE_HINTS, CUSTOMER_ACTIVITY_LABELS, JOURNEY_INACTIVE_DAYS, JOURNEY_LIVE_DATA_DAYS, JOURNEY_STUCK_DAYS, PRE_OPERATION_STAGES,
  SITE_CONNECTION_STATUS_LABELS, SITE_LIFECYCLE_LABELS, SITE_LIFECYCLE_STAGES,
  type CustomerActivityType, type JourneySuggestionDto, type JourneySuggestionEvidence, type SiteConnectionStatus, type SiteLifecycleStage,
} from '@dt/shared';

const DAY = 86_400_000;
const stageIdx = (s: SiteLifecycleStage): number => SITE_LIFECYCLE_STAGES.indexOf(s);
const isPre = (s: SiteLifecycleStage): boolean => (PRE_OPERATION_STAGES as readonly string[]).includes(s);
/** dd/MM/yyyy in Vietnam time (UTC+7), the display zone of the whole product. */
export const fmtDate = (d: Date): string => { const v = new Date(d.getTime() + 7 * 3_600_000); return `${String(v.getUTCDate()).padStart(2, '0')}/${String(v.getUTCMonth() + 1).padStart(2, '0')}/${v.getUTCFullYear()}`; };
/** Whole days `a` is before `b` (negative when `a` is after `b`: a record dated after the org clock counts as fresh). */
const ageDays = (a: Date, b: Date): number => Math.floor((b.getTime() - a.getTime()) / DAY);

export interface RuleSite {
  id: string; name: string; customerId: string; lifecycleStage: SiteLifecycleStage; isDraft: boolean; createdAt: Date;
  telemetrySource: 'simulated' | 'vendor'; connectionStatus: SiteConnectionStatus;
}
export interface RuleCustomer { id: string; name: string; code: string; createdAt: Date }
export interface RuleActivity { type: CustomerActivityType; occurredAt: Date }
export interface RuleTicket { code: string; title: string; createdAt: Date }
export interface RuleInput {
  /** Org clock (frozen demo_now for demo orgs). */
  now: Date;
  /** Real clock: vendor `lastSampleAt` is real time even for a demo org. */
  wallNow: Date;
  customers: Map<string, RuleCustomer>;
  /** Non-draft and draft sites of the customers involved (drafts are skipped, but counted nowhere). */
  sites: RuleSite[];
  /** Only sites that may produce site-level output (the `siteId` filter); undefined = all. */
  candidateSiteIds?: Set<string>;
  /** Only customers that may produce `no_activity` (the `customerId`/`siteId` filter); undefined = all. */
  candidateCustomerIds?: Set<string>;
  /** Latest history `enteredAt` of the site's CURRENT stage (absent → estimated from `createdAt`). */
  stageEnteredAt: Map<string, Date>;
  /** Latest activity linked to the site / to the customer (any site, or none). */
  latestActivityBySite: Map<string, RuleActivity>;
  latestActivityByCustomer: Map<string, RuleActivity>;
  openTicketBySite: Map<string, RuleTicket & { count: number }>;
  /** Latest simulated telemetry sample per site. */
  latestSampleBySite: Map<string, Date>;
  /** Vendor connection per site. */
  vendorBySite: Map<string, { status: string; lastSampleAt: Date | null }>;
}

/** Pure rule evaluation over already-loaded rows: the same input always gives the same output (sorted: stage, stuck_stage, no_activity; days desc). */
export function computeSuggestions(input: RuleInput): JourneySuggestionDto[] {
  const { now } = input;
  const live = sitesByCustomer(input.sites);
  const out: JourneySuggestionDto[] = [];
  const staged = new Set<string>();
  for (const s of input.sites) {
    if (s.isDraft || (input.candidateSiteIds && !input.candidateSiteIds.has(s.id))) continue;
    const c = input.customers.get(s.customerId);
    if (!c) continue;
    const s1 = stageSuggestion(s, input, live.get(s.customerId)?.length === 1);
    if (!s1) continue;
    staged.add(s.id);
    out.push({
      id: `stage:${s.id}:${s1.to}`, kind: 'stage', customerId: c.id, customerName: c.name, customerCode: c.code, siteId: s.id, siteName: s.name,
      currentStage: s.lifecycleStage, suggestedStage: s1.to, reason: s1.reason, evidence: s1.evidence, since: s1.since.toISOString(), days: Math.max(0, ageDays(s1.since, now)), simulated: s1.simulated,
    });
  }
  for (const s of input.sites) {
    if (s.isDraft || !isPre(s.lifecycleStage) || staged.has(s.id) || (input.candidateSiteIds && !input.candidateSiteIds.has(s.id))) continue;
    const c = input.customers.get(s.customerId);
    if (!c) continue;
    const entered = input.stageEnteredAt.get(s.id);
    const since = entered ?? s.createdAt;
    const age = ageDays(since, now);
    if (age <= JOURNEY_STUCK_DAYS) continue;
    out.push({
      id: `stuck:${s.id}`, kind: 'stuck_stage', customerId: c.id, customerName: c.name, customerCode: c.code, siteId: s.id, siteName: s.name, currentStage: s.lifecycleStage,
      suggestedActivityType: 'goi_dien',
      reason: `${s.name} đã ở giai đoạn "${SITE_LIFECYCLE_LABELS[s.lifecycleStage]}" ${age} ngày, hãy liên hệ khách hàng để thúc đẩy bước tiếp theo.`,
      evidence: [
        { label: 'Giai đoạn hiện tại', value: SITE_LIFECYCLE_LABELS[s.lifecycleStage] },
        { label: 'Vào giai đoạn từ', value: `${fmtDate(since)}${entered ? '' : ' (ước tính)'}` },
        { label: 'Số ngày ở giai đoạn này', value: String(age) },
      ],
      since: since.toISOString(), days: age, simulated: false,
    });
  }
  for (const [customerId, sites] of live) {
    if (input.candidateCustomerIds && !input.candidateCustomerIds.has(customerId)) continue;
    const c = input.customers.get(customerId);
    const pre = sites.filter((s) => isPre(s.lifecycleStage));
    if (!c || !pre.length) continue;
    const last = input.latestActivityByCustomer.get(customerId);
    const since = last?.occurredAt ?? c.createdAt;
    const age = ageDays(since, now);
    if (age <= JOURNEY_INACTIVE_DAYS) continue;
    out.push({
      id: `inactive:${customerId}`, kind: 'no_activity', customerId, customerName: c.name, customerCode: c.code, suggestedActivityType: 'goi_dien',
      reason: `${c.name} chưa có hoạt động chăm sóc nào trong ${age} ngày, trong khi còn ${pre.length} công trình chưa vận hành.`,
      evidence: [
        last ? { label: 'Hoạt động gần nhất', value: `${CUSTOMER_ACTIVITY_LABELS[last.type]} ngày ${fmtDate(last.occurredAt)}` } : { label: 'Hoạt động gần nhất', value: `Chưa có (tính từ ngày tạo khách hàng ${fmtDate(c.createdAt)})` },
        { label: 'Công trình chưa vận hành', value: pre.map((s) => s.name).join(', ') },
        { label: 'Số ngày không hoạt động', value: String(age) },
      ],
      since: since.toISOString(), days: age, simulated: false,
    });
  }
  const rank = { stage: 0, stuck_stage: 1, no_activity: 2 } as const;
  return out.sort((a, b) => rank[a.kind] - rank[b.kind] || (b.days ?? 0) - (a.days ?? 0) || a.id.localeCompare(b.id));
}

function sitesByCustomer(sites: RuleSite[]): Map<string, RuleSite[]> {
  const m = new Map<string, RuleSite[]>();
  for (const s of sites) if (!s.isDraft) (m.get(s.customerId) ?? m.set(s.customerId, []).get(s.customerId)!).push(s);
  return m;
}

interface StageHit { to: SiteLifecycleStage; reason: string; evidence: JourneySuggestionEvidence[]; since: Date; simulated: boolean }

/** First matching rule wins; forward-only. */
function stageSuggestion(s: RuleSite, i: RuleInput, onlySite: boolean): StageHit | null {
  const cur = s.lifecycleStage;
  const label = SITE_LIFECYCLE_LABELS;
  if (cur === 'lap_dat') {
    const ev = liveEvidence(s, i);
    if (ev) return { to: 'van_hanh', reason: `${s.name} đang lắp đặt nhưng đã có dữ liệu vận hành${ev.simulated ? ' (mô phỏng)' : ''}, nên chuyển sang giai đoạn "${label.van_hanh}".`, evidence: ev.evidence, since: ev.since, simulated: ev.simulated };
  }
  if (cur === 'van_hanh') {
    const t = i.openTicketBySite.get(s.id);
    if (t) return {
      to: 'bao_tri', reason: `${s.name} đang có phiếu bảo trì chưa hoàn thành, nên chuyển sang giai đoạn "${label.bao_tri}".`, since: t.createdAt, simulated: false,
      evidence: [{ label: 'Phiếu bảo trì', value: `${t.code} - ${t.title}` }, { label: 'Ngày tạo phiếu', value: fmtDate(t.createdAt) }, ...(t.count > 1 ? [{ label: 'Số phiếu chưa hoàn thành', value: String(t.count) }] : [])],
    };
  }
  const act = i.latestActivityBySite.get(s.id) ?? (onlySite ? i.latestActivityByCustomer.get(s.customerId) : undefined);
  const to = act && ACTIVITY_STAGE_HINTS[act.type];
  if (act && to && stageIdx(to) > stageIdx(cur)) {
    const entered = i.stageEnteredAt.get(s.id) ?? s.createdAt;
    if (act.occurredAt.getTime() > entered.getTime()) return {
      to, reason: `Hoạt động "${CUSTOMER_ACTIVITY_LABELS[act.type]}" của ${s.name} cho thấy công trình có thể đã sang giai đoạn "${label[to]}".`, since: act.occurredAt, simulated: false,
      evidence: [{ label: 'Hoạt động gần nhất', value: `${CUSTOMER_ACTIVITY_LABELS[act.type]} ngày ${fmtDate(act.occurredAt)}` }, { label: 'Giai đoạn hiện tại', value: `${label[cur]} (từ ${fmtDate(entered)})` }],
    };
  }
  return null;
}

function liveEvidence(s: RuleSite, i: RuleInput): { evidence: JourneySuggestionEvidence[]; since: Date; simulated: boolean } | null {
  const win = JOURNEY_LIVE_DATA_DAYS * DAY;
  if (s.telemetrySource === 'vendor') {
    const v = i.vendorBySite.get(s.id);
    if (v && v.status === 'connected' && v.lastSampleAt && i.wallNow.getTime() - v.lastSampleAt.getTime() <= win) {
      return { since: v.lastSampleAt, simulated: false, evidence: [{ label: 'Kết nối nhà cung cấp', value: 'Đã kết nối' }, { label: 'Dữ liệu gần nhất', value: fmtDate(v.lastSampleAt) }] };
    }
  } else {
    const t = i.latestSampleBySite.get(s.id);
    if (t && i.now.getTime() - t.getTime() <= win) {
      return { since: t, simulated: true, evidence: [{ label: 'Dữ liệu sản lượng (mô phỏng)', value: `Mẫu gần nhất ${fmtDate(t)}` }, { label: 'Trạng thái kết nối', value: SITE_CONNECTION_STATUS_LABELS[s.connectionStatus] }] };
    }
  }
  if (s.connectionStatus === 'da_ket_noi') {
    return { since: i.stageEnteredAt.get(s.id) ?? s.createdAt, simulated: false, evidence: [{ label: 'Trạng thái kết nối', value: SITE_CONNECTION_STATUS_LABELS.da_ket_noi }] };
  }
  return null;
}
