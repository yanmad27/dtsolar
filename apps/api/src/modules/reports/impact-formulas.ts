/**
 * Impact estimates: the ONLY place the constants and formulas live (documented in docs/api-contract.md "Impact metrics").
 * Every value built from these is `source: 'estimated'` (UI: "mô phỏng"). Replace the constants with measured DTSOLAR figures when known.
 */
/** Manual portal check avoided per site per day (hours): ~6 minutes logging in to the vendor portal. */
export const MANUAL_CHECK_HOURS_PER_SITE_DAY = 0.1;
/** Manual triage avoided per detected incident (hours). */
export const TRIAGE_HOURS_PER_INCIDENT = 0.5;
/** Fully loaded cost of one staff hour (VND). */
export const STAFF_HOUR_COST_VND = 80_000;

export const STAFF_HOURS_FORMULA = `staffHoursSaved = sitesManaged × days × ${MANUAL_CHECK_HOURS_PER_SITE_DAY} + incidentsDetected × ${TRIAGE_HOURS_PER_INCIDENT}`;
export const COST_FORMULA = `costSavedVnd = staffHoursSaved × ${STAFF_HOUR_COST_VND}`;
export const PLATFORMS_FORMULA = 'platformsReplaced = số hãng inverter khác nhau (connector_vendor) của các công trình đang quản lý';

export function estimateStaffHours(sites: number, days: number, incidents: number): number {
  return Math.round((sites * days * MANUAL_CHECK_HOURS_PER_SITE_DAY + incidents * TRIAGE_HOURS_PER_INCIDENT) * 10) / 10;
}
export const estimateCostVnd = (hours: number): number => Math.round(hours * STAFF_HOUR_COST_VND);
