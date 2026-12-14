import { SITE_LIFECYCLE_LABELS, SITE_LIFECYCLE_STAGES, type SiteLifecycleStage, type SiteStageDates } from '@dt/shared';
import { formatDate, formatVnInstant, type Step } from '@/core';

export interface LifecycleInput { lifecycleStage?: SiteLifecycleStage | null; isDraft?: boolean; commissioningDate?: string | null; /** Real per-stage dates; estimated ones render as "~dd/MM/yyyy". */ stageDates?: SiteStageDates | null }
export interface LifecycleResult { steps: Step[]; /** Vietnamese note under the stepper (draft / no data), else null. */ note: string | null }

/**
 * Stepper of a site/project from its persisted `lifecycleStage`: stages before it = done, it = current, later = todo.
 * Dates: `stageDates` (stage history; estimated → "~"), else vận hành = commissioningDate, bảo trì = earliest ticket `createdAt`; other stages carry none (never inferred).
 * Draft site → no done/current marks + "Bản nháp"; no stage → all todo + "chưa có dữ liệu".
 */
export function deriveLifecycleSteps(site: LifecycleInput, firstTicketAt?: string | null): LifecycleResult {
  const idx = site.lifecycleStage ? SITE_LIFECYCLE_STAGES.indexOf(site.lifecycleStage) : -1;
  const inactive = site.isDraft || idx < 0;
  const at = (s: SiteLifecycleStage): string | null => {
    const d = site.stageDates?.[s];
    if (d) return `${d.estimated ? '~' : ''}${formatVnInstant(new Date(d.enteredAt))}`;
    if (s === 'van_hanh') return site.commissioningDate ? formatDate(site.commissioningDate) : null;
    if (s === 'bao_tri') return firstTicketAt ? formatDate(new Date(firstTicketAt)) : null;
    return null;
  };
  const steps: Step[] = SITE_LIFECYCLE_STAGES.map((s, i) => ({
    label: SITE_LIFECYCLE_LABELS[s],
    state: inactive ? 'todo' : i < idx ? 'done' : i === idx ? 'current' : 'todo',
    at: inactive || i > idx ? null : at(s), // no dates after the current stage
  }));
  return { steps, note: site.isDraft ? 'Bản nháp: công trình chưa được xuất bản.' : idx < 0 ? 'Chưa có dữ liệu giai đoạn.' : null };
}
