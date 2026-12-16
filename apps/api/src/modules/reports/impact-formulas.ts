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

export const STAFF_HOURS_FORMULA = `staffHoursSaved = Σ ngày hoạt động của từng công trình trong kỳ (cả mô phỏng, trừ ngừng hoạt động/bản nháp; tính từ max(ngày tạo, đầu kỳ) đến min(ngày xóa, cuối kỳ)) × ${MANUAL_CHECK_HOURS_PER_SITE_DAY} + incidentsDetected × ${TRIAGE_HOURS_PER_INCIDENT}`;
export const COST_FORMULA = `costSavedVnd = staffHoursSaved × ${STAFF_HOUR_COST_VND}`;
export const PLATFORMS_FORMULA = 'platformsReplaced = số hãng inverter khác nhau (connector_vendor) của các công trình thật (không mô phỏng) đang hoạt động';

/** `siteDays` = Σ per-site active days inside the window. */
export function estimateStaffHours(siteDays: number, incidents: number): number {
  return Math.round((siteDays * MANUAL_CHECK_HOURS_PER_SITE_DAY + incidents * TRIAGE_HOURS_PER_INCIDENT) * 10) / 10;
}
export const estimateCostVnd = (hours: number): number => Math.round(hours * STAFF_HOUR_COST_VND);
