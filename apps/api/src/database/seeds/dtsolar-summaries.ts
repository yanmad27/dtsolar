/**
 * The 10 authored `demo_screen_summaries` rows S1-S10 of docs/demo-fixture-spec.md section 8, keys and JSON copied literally.
 * range_key: W7 (= 2025-01-14..2025-01-20) for dashboard/customers, D20 (= 2025-01-20..2025-01-20) for monitoring.
 * scope_key: 'org' for org rows, the site id as a decimal string for the Long An 1 rows (filled in by the step).
 */
export interface SummaryRow { row: string; screen: 'dashboard' | 'customers' | 'monitoring'; metricKey: string; scope: 'org' | 'site'; rangeKey: 'W7' | 'D20'; value: unknown }

export const SUMMARY_SITE_SLUG = 'long-an-1';

/**
 * S6-S8 (site capacity 86,24 MWp, today 405,8 MWh, day curve) were design-06 parity values that belong to the whole org, not to Long An 1 (5,2 MWp).
 * They are retired (#157): monitoring now shows the site's real capacity/energy/curve. The seed step deletes any leftover rows.
 */
export const RETIRED_SITE_METRIC_KEYS = ['site.header.capacityKwp', 'kpi.today', 'curve.day'];

export const SUMMARY_ROWS: SummaryRow[] = [
  { row: 'S1', screen: 'dashboard', metricKey: 'production.series', scope: 'org', rangeKey: 'W7', value: {
    days: ['2025-01-14', '2025-01-15', '2025-01-16', '2025-01-17', '2025-01-18', '2025-01-19', '2025-01-20'],
    mwh: [52.1, 55.3, 56.7, 58.9, 60.1, 61.5, 61.2], prPct: [85.4, 86.8, 86.4, 88.0, 89.5, 89.8, 90.5], totalMwh: 405.8, previousTotalMwh: 382.1, deltaPct: 6.2 } },
  { row: 'S2', screen: 'dashboard', metricKey: 'siteStatus.labels', scope: 'org', rangeKey: 'W7', value: { dang_hoat_dong: '82,3', giam_hieu_suat: '12,7', su_co: '5,0' } },
  { row: 'S3', screen: 'dashboard', metricKey: 'kpi.openIncidents.previous', scope: 'org', rangeKey: 'W7', value: { previous: 11 } },
  { row: 'S4', screen: 'dashboard', metricKey: 'ai.suggestion', scope: 'org', rangeKey: 'W7', value: {
    siteName: 'NM ĐMT Long An 1',
    headline: 'Công trình NM ĐMT Long An 1 đang có dấu hiệu giảm hiệu suất.',
    body: 'Sản lượng 7 ngày gần nhất thấp hơn 18,7% so với mức trung bình của 4 tuần trước (61,8 MWh/ngày). Hiệu suất (PR) ở mức 78,4%, thấp hơn ngưỡng thông thường (~86–90%).',
    recommendation: 'Kiểm tra, vệ sinh tấm pin và rà soát inverter (đặc biệt INV-02) trong 1–2 ngày tới.' } },
  { row: 'S5', screen: 'customers', metricKey: 'kpi.active.previous', scope: 'org', rangeKey: 'W7', value: { previous: 107 } },
  { row: 'S9', screen: 'monitoring', metricKey: 'weather', scope: 'site', rangeKey: 'D20', value: { tempC: 32, condition: 'Ít mây', humidityPct: 62, windMs: 3.2, windDir: 'ĐB', irradianceWm2: 728 } },
  { row: 'S10', screen: 'monitoring', metricKey: 'events.recent', scope: 'site', rangeKey: 'D20', value: [
    { at: '2025-01-20T05:36:00Z', tone: 'ok', title: 'Hệ thống hoạt động ổn định', text: 'Công suất đạt 3,9 MWp, PR 78,4%.' },
    { at: '2025-01-20T03:15:00Z', tone: 'warn', title: 'Nhiệt độ inverter cao', text: 'INV-02: 74 °C (ngưỡng cảnh báo 75 °C). Đang theo dõi.' },
    { at: '2025-01-20T01:57:00Z', tone: 'info', title: 'Kết nối lại thiết bị', text: 'INV-03 đã kết nối trở lại sau 2 phút mất kết nối.' },
    { at: '2025-01-19T22:32:00Z', tone: 'ok', title: 'Bắt đầu phát điện', text: 'Hệ thống bắt đầu phát điện lúc 05:32, công suất 40 kW.' }] },
];

/** Domain samples at 2025-01-20T05:30Z (20/01 12:30 VN) for Long An 1 (spec section 5): serial suffix -> [V, A, °C]; null = keep the simulated value. */
/** The 05:30Z slot is the spec instant; the 05:45Z slot (= demo_now, the latest sample the monitoring endpoints read) carries the same readings. */
export const LA1_SAMPLE_AT = ['2025-01-20 05:30:00', '2025-01-20 05:45:00'];
export const LA1_SAMPLES: Record<string, [number | null, number | null, number]> = {
  'INV-01': [1103.4, 94.8, 51.9], 'INV-02': [1101.9, 95.6, 74.0], 'INV-03': [1104.7, 93.9, 52.3],
  'INV-04': [null, null, 47.0], 'INV-05': [null, null, 48.0], 'INV-06': [null, null, 47.5], 'INV-07': [null, null, 47.5],
};
/** Long An 1 performance ratio (%) per day, exact through telemetry_daily (PR = energy / (kWp x irradiation)). */
export const LA1_PR_PCT: Record<string, number> = { '2025-01-20': 78.4, '2025-01-19': 77.1 };
/** Device health of the three featured inverters (spec section 5: Khỏe mạnh / Cảnh báo nhẹ / Khỏe mạnh). */
export const LA1_STATUS: Record<string, 'online' | 'warning'> = { 'INV-01': 'online', 'INV-02': 'warning', 'INV-03': 'online' };
