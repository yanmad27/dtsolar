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

const vi = (n: number): string => n.toLocaleString('vi-VN');
export const STAFF_HOURS_FORMULA = `Giờ công tiết kiệm = tổng số ngày hoạt động của từng công trình trong kỳ (kể cả mô phỏng, trừ công trình ngừng hoạt động hoặc bản nháp) × ${vi(MANUAL_CHECK_HOURS_PER_SITE_DAY)} giờ + số sự cố × ${vi(TRIAGE_HOURS_PER_INCIDENT)} giờ`;
export const COST_FORMULA = `Chi phí tiết kiệm = giờ công tiết kiệm × ${vi(STAFF_HOUR_COST_VND)} ₫/giờ`;
export const PLATFORMS_FORMULA = 'Nền tảng giám sát thay thế = số hãng inverter khác nhau của các công trình thật (không mô phỏng) đang hoạt động';

/** `siteDays` = Σ per-site active days inside the window. */
export function estimateStaffHours(siteDays: number, incidents: number): number {
  return Math.round((siteDays * MANUAL_CHECK_HOURS_PER_SITE_DAY + incidents * TRIAGE_HOURS_PER_INCIDENT) * 10) / 10;
}
export const estimateCostVnd = (hours: number): number => Math.round(hours * STAFF_HOUR_COST_VND);
