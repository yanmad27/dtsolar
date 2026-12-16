import { definePermissions } from '../core/permissions';
import type { ListResponse } from '../core/pagination';
import type { Severity } from './domain';
import type { SiteLifecycleStage, SiteStageDates, SiteStageTransitionInput } from './sites';

/** Customer lifecycle story (docs/api-contract.md): activity log + journey. Read follows `customers:read`. */
export const CustomerActivityPermission = definePermissions(
  { WRITE: 'customers:activity_write' },
  { MANAGER: ['customers:activity_write'], TECHNICIAN: ['customers:activity_write'] },
);

export const CUSTOMER_ACTIVITY_TYPES = ['goi_dien', 'gap_mat', 'khao_sat', 'gui_bao_gia', 'ky_hop_dong', 'ghi_chu'] as const;
export type CustomerActivityType = (typeof CUSTOMER_ACTIVITY_TYPES)[number];
export const CUSTOMER_ACTIVITY_LABELS: Record<CustomerActivityType, string> = {
  goi_dien: 'Gọi điện', gap_mat: 'Gặp mặt', khao_sat: 'Khảo sát', gui_bao_gia: 'Gửi báo giá', ky_hop_dong: 'Ký hợp đồng', ghi_chu: 'Ghi chú',
};
export const ACTIVITY_SOURCES = ['manual', 'demo'] as const;
export type ActivitySource = (typeof ACTIVITY_SOURCES)[number];
export const CUSTOMER_ACTIVITY_NOTE_MAX = 2000;
/** `entityType` used when attaching files to an activity (`POST /files`, `GET /files?entityType=&entityId=`). */
export const CUSTOMER_ACTIVITY_FILE_ENTITY = 'customer_activity';

export interface CustomerActivityDto {
  id: string;
  customerId: string;
  siteId: string | null;
  type: CustomerActivityType;
  occurredAt: string;
  note: string | null;
  source: ActivitySource;
  actor: { id: string; fullName: string } | null;
  createdAt: string;
  updatedAt: string;
}
export type CustomerActivityListResponse = ListResponse<CustomerActivityDto>;

export interface CustomerActivityInput {
  type: CustomerActivityType;
  occurredAt?: string;
  siteId?: string | null;
  note?: string | null;
}
export type UpdateCustomerActivityInput = Partial<CustomerActivityInput>;

/** Activity logged together with a stage change (occurredAt = the transition's enteredAt, siteId = the site; note defaults to the transition note). */
export interface StageChangeActivityInput { type: CustomerActivityType; note?: string | null }
/** `POST /sites/:id/stage-transitions`: `activity` additionally needs `customers:activity_write` (403 otherwise). */
export interface SiteStageTransitionWithActivityInput extends SiteStageTransitionInput { activity?: StageChangeActivityInput }
export const BULK_STAGE_MAX_SITES = 50;
/** `POST /customers/:id/stage-transitions`: one transition for several sites of one customer; `logActivity` writes one activity per site. */
export interface BulkStageTransitionInput {
  siteIds: string[];
  toStage: SiteLifecycleStage;
  enteredAt?: string;
  note?: string | null;
  logActivity?: StageChangeActivityInput;
}

export const JOURNEY_EVENT_KINDS = ['site_created', 'stage_changed', 'commissioned', 'alert', 'ticket', 'activity'] as const;
export type JourneyEventKind = (typeof JOURNEY_EVENT_KINDS)[number];

export interface JourneyEventDto {
  /** Stable per source row, e.g. `activity:12`, `stage:7`, `alert:3`, `ticket:9`, `site_created:4`, `commissioned:4`. */
  key: string;
  kind: JourneyEventKind;
  occurredAt: string;
  siteId: string | null;
  title: string;
  detail: string | null;
  actor: { id: string; fullName: string } | null;
  /** `manual` | `demo` for user-entered rows; `system` for derived rows (site created, commissioning, alerts, tickets). */
  source: ActivitySource | 'system';
  /** Source row ids (decimal strings) so the UI can link: `{ activityId }`, `{ stageHistoryId }`, `{ alertId }`, `{ ticketId }`, `{ siteId }`. */
  ref: { siteId?: string; activityId?: string; stageHistoryId?: string; alertId?: string; ticketId?: string };
  /** Kind-specific small fields: `activityType`, `fromStage`/`toStage`, `severity`, `status`. */
  /** Additive: true for events derived from a simulator site (`telemetrySource !== 'vendor'`: site_created, commissioned, alert, ticket); the UI marks them "mô phỏng". Absent/false otherwise. */
  simulated?: boolean;
  meta: { activityType?: CustomerActivityType; fromStage?: SiteLifecycleStage | null; toStage?: SiteLifecycleStage; severity?: Severity; status?: string };
}

export interface JourneySiteDto {
  id: string;
  code: string | null;
  name: string;
  lifecycleStage: SiteLifecycleStage;
  stageDates: SiteStageDates;
  commissioningDate: string | null;
  /** Additive: draft site (`status = ban_nhap`); the stage action is hidden for drafts like on the project hub. */
  isDraft?: boolean;
  /** Additive: `vendor` = real vendor data, `simulated` = simulator. */
  telemetrySource?: 'simulated' | 'vendor';
  /** Web link target: `/projects/${id}`. */
  projectPath: string;
}

export interface CustomerJourneyDto {
  customerId: string;
  sites: JourneySiteDto[];
  events: JourneyEventDto[];
  /** True when older alerts/tickets/activities were cut off by the per-source bound. */
  truncated: boolean;
}
