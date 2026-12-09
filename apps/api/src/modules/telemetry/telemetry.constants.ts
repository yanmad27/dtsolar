export const TELEMETRY_QUEUE = 'telemetry';
/** Generate (upsert) telemetry for one site; org comes from the core queue payload. Data: {siteId, fromDate?}. */
export const JOB_GENERATE_SITE = 'telemetry.generate-site';
/** System job (no org): top up the last 2 local days for every site, so "today" keeps growing. */
export const JOB_REFRESH_ALL = 'telemetry.refresh-all';
export interface GenerateSiteData { siteId: string; fromDate?: string }
