import { SITE_LIFECYCLE_LABELS, SITE_LIFECYCLE_STAGES, type JourneyEventDto, type SiteLifecycleStage, type SiteStageDates } from '@dt/shared';
import { formatVnInstant, vnDateOf, vnDayStart } from '@/core';

export interface StageCell { stage: SiteLifecycleStage; label: string; state: 'done' | 'current' | 'todo'; /** dd/MM/yyyy, "~dd/MM/yyyy" when estimated, "—" when unknown. */ at: string; estimated: boolean }

/** Stage steps with real per-stage dates (`stageDates`); estimated dates carry a "~" prefix, unknown stays "—". */
export function stageCells(current: SiteLifecycleStage | null | undefined, dates: SiteStageDates | null | undefined): StageCell[] {
  const idx = current ? SITE_LIFECYCLE_STAGES.indexOf(current) : -1;
  return SITE_LIFECYCLE_STAGES.map((stage, i) => {
    const d = dates?.[stage] ?? null;
    return {
      stage, label: SITE_LIFECYCLE_LABELS[stage], state: idx < 0 ? 'todo' : i < idx ? 'done' : i === idx ? 'current' : 'todo',
      at: d ? `${d.estimated ? '~' : ''}${formatVnInstant(new Date(d.enteredAt))}` : '—', estimated: !!d?.estimated,
    };
  });
}

/** Events ascending (API order), optionally one site; newest-first when `newestFirst`. Events with no site always stay. */
export function visibleEvents(events: JourneyEventDto[], siteId: string | '', newestFirst = false): JourneyEventDto[] {
  const list = siteId ? events.filter((e) => e.siteId === siteId) : events.slice();
  return newestFirst ? list.reverse() : list;
}

/** `yyyy-MM-dd` (VN day) → ISO instant at the start of that day for the API (`enteredAt` / `occurredAt`). */
export const dayToIso = (day: string): string => vnDayStart(day).toISOString();
export const todayOf = (now: Date | null): string => (now ? vnDateOf(now) : '');
