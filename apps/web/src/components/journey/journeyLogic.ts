import { SITE_LIFECYCLE_LABELS, SITE_LIFECYCLE_STAGES, type JourneyEventDto, type SiteLifecycleStage, type SiteStageDates } from '@dt/shared';
import { formatVnInstant, vnDateOf, vnDayStart } from '@/core';

export interface StageCell { stage: SiteLifecycleStage; label: string; state: 'done' | 'current' | 'todo'; /** dd/MM/yyyy, "~dd/MM/yyyy" when estimated, "—" when unknown. */ at: string; estimated: boolean }

/** Stage steps with real per-stage dates (`stageDates`); estimated dates carry a "~" prefix, unknown stays "—". */
export function stageCells(current: SiteLifecycleStage | null | undefined, dates: SiteStageDates | null | undefined): StageCell[] {
  const idx = current ? SITE_LIFECYCLE_STAGES.indexOf(current) : -1;
  return SITE_LIFECYCLE_STAGES.map((stage, i) => {
    const d = dates?.[stage] ?? null;
    const state = idx < 0 ? 'todo' : i < idx ? 'done' : i === idx ? 'current' : 'todo';
    return {
      stage, label: SITE_LIFECYCLE_LABELS[stage], state, // stages after the current one never show a date
      at: d && state !== 'todo' ? `${d.estimated ? '~' : ''}${formatVnInstant(new Date(d.enteredAt))}` : '—', estimated: !!d?.estimated && state !== 'todo',
    };
  });
}

/** Events ascending (API order), optionally one site; newest-first when `newestFirst`. Events with no site (e.g. customer-level activities) always stay. */
export function visibleEvents(events: JourneyEventDto[], siteId: string | '', newestFirst = false): JourneyEventDto[] {
  const list = siteId ? events.filter((e) => e.siteId === null || e.siteId === siteId) : events.slice();
  return newestFirst ? list.reverse() : list;
}

/** `yyyy-MM-dd` (VN day) → ISO instant at the start of that day for the API (`enteredAt` / `occurredAt`). */
export const dayToIso = (day: string): string => vnDayStart(day).toISOString();
/** Today (Vietnam day) from the real clock. Records the user makes now (activities, stage changes) default to the real date, NOT the org demo clock (`useOrgNow`, frozen at `demo_now` for demo orgs). */
export const realToday = (): string => vnDateOf(new Date());

/** Latest recorded (non-estimated) stage entry: its instant and VN day. The API rejects earlier dates; the same day (tie) is allowed. */
export function latestStageEntry(dates?: SiteStageDates | null): { iso: string; day: string } | null {
  const isos = Object.values(dates ?? {}).filter((d) => d && !d.estimated).map((d) => new Date(d!.enteredAt).toISOString()).sort();
  const iso = isos.at(-1);
  return iso ? { iso, day: vnDateOf(new Date(iso)) } : null;
}

export const nextLifecycleStage = (current: SiteLifecycleStage | null | undefined): SiteLifecycleStage | undefined => {
  const i = current ? SITE_LIFECYCLE_STAGES.indexOf(current) : -1;
  return i >= 0 ? SITE_LIFECYCLE_STAGES[i + 1] : undefined;
};
