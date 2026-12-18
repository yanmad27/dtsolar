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
