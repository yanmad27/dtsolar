/**
 * Seed profile of a demo org (`organizations.demo_profile`). 'full' = the whole mock set (fresh DBs, CI, local dev). 'minimal' = only the north-star
 * set: customer KH-0009 and site long-an-1 with their devices, telemetry, alert/analysis/tickets and summaries. Steps filter their fixtures through
 * these helpers and skip (never throw) when a filtered or absent site is referenced.
 */
export type DemoProfile = 'full' | 'minimal';
export const MINIMAL_SITE_SLUG = 'long-an-1';
export const MINIMAL_CUSTOMER_CODE = 'KH-0009';

export const asDemoProfile = (v: unknown): DemoProfile => (v === 'minimal' ? 'minimal' : 'full');
export const keepSite = (p: DemoProfile, slug: string): boolean => p === 'full' || slug === MINIMAL_SITE_SLUG;
export const keepCustomer = (p: DemoProfile, code: string): boolean => p === 'full' || code === MINIMAL_CUSTOMER_CODE;
/** Authored org-scope summary rows that override live Dashboard/Customers figures with the mock fleet (S1 production, S2 siteStatus, S3 openIncidents, S5 customers active). Not created under 'minimal'; S4 ai.suggestion and the long-an-1 site rows stay. */
export const MOCK_FLEET_SUMMARY_ROWS: readonly string[] = ['S1', 'S2', 'S3', 'S5'];
export const keepSummaryRow = (p: DemoProfile, row: string): boolean => p === 'full' || !MOCK_FLEET_SUMMARY_ROWS.includes(row);
