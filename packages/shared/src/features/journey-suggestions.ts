import type { CustomerActivityType } from './customer-journey';
import type { SiteLifecycleStage } from './sites';

/** Read-only lifecycle suggestions and reminders (docs/api-contract.md, "Journey suggestions"). Derived on request; nothing is stored. */
export const JOURNEY_SUGGESTION_KINDS = ['stage', 'stuck_stage', 'no_activity'] as const;
export type JourneySuggestionKind = (typeof JOURNEY_SUGGESTION_KINDS)[number];

/** A non-draft site in a pre-operation stage for longer than this many days (since it entered the stage) is "stuck". */
export const JOURNEY_STUCK_DAYS = 30;
/** A customer with a pre-operation site and no activity for longer than this many days needs a follow-up. */
export const JOURNEY_INACTIVE_DAYS = 14;
/** Live data counts as "recent" when the latest sample is at most this many days old. */
export const JOURNEY_LIVE_DATA_DAYS = 7;
export const PRE_OPERATION_STAGES = ['tu_van', 'khao_sat', 'bao_gia', 'lap_dat'] as const satisfies readonly SiteLifecycleStage[];
export const JOURNEY_SUGGESTIONS_DEFAULT_LIMIT = 50;
export const JOURNEY_SUGGESTIONS_MAX_LIMIT = 100;

/** Activity types that move a site forward (when the target stage is ahead of the current one). */
export const ACTIVITY_STAGE_HINTS: Partial<Record<CustomerActivityType, SiteLifecycleStage>> = {
  khao_sat: 'khao_sat', gui_bao_gia: 'bao_gia', ky_hop_dong: 'lap_dat',
};

export interface JourneySuggestionEvidence { label: string; value: string }

export interface JourneySuggestionDto {
  /** Stable key: `stage:<siteId>:<toStage>` | `stuck:<siteId>` | `inactive:<customerId>`. */
  id: string;
  kind: JourneySuggestionKind;
  customerId: string;
  customerName: string;
  customerCode?: string;
  siteId?: string;
  siteName?: string;
  currentStage?: SiteLifecycleStage;
  /** `stage` kind only. */
  suggestedStage?: SiteLifecycleStage;
  /** Reminders: the activity staff should log/do next (e.g. `goi_dien`). */
  suggestedActivityType?: CustomerActivityType;
  /** Vietnamese UI text. */
  reason: string;
  evidence: JourneySuggestionEvidence[];
  /** ISO instant the situation started (evidence start, stage entry, last activity). */
  since: string;
  /** Whole days from `since` to the org clock now (never negative). */
  days?: number;
  /** True when the evidence relies on simulated ("mô phỏng") data. */
  simulated: boolean;
}

export interface JourneySuggestionsResponse { items: JourneySuggestionDto[]; total: number }
export interface JourneySuggestionsQuery { customerId?: string; siteId?: string; limit?: number }
