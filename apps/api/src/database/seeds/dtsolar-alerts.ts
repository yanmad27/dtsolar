import type { AlertDetail, AlertStatus, AlertType, AnalysisWindow, CauseCode, DataCoverage, EvidenceItem, Recommendation, Severity } from '@dt/shared';
import { vn } from './dtsolar-fixture';

/**
 * Pure, deterministic DTSOLAR alerts and fixture analyses (docs/demo-fixture-spec.md section 6). AUTHORED rows: the seed
 * does not run the detector for DTSOLAR (severities deliberately disagree with the detection rule). Natural key: `fixtureKey`.
 */
export const FIXTURE_ALERT_KEY = 'alert-la1-output-drop';
/** `organizations.last_detection_at` ("Cập nhật: 20/01/2025 10:30" VN). */
export const LAST_DETECTION_AT = new Date(Date.UTC(2025, 0, 20, 3, 30, 0));
export const FIXTURE_ANALYZER = 'fixture-v1';
export const TICKET_ALERT_KEY = 'alert-fx-09'; // alert #9, linked by ticket BT-250116-0043

export interface AlertFx {
  n: number; key: string; siteSlug: string; device: string | null; type: AlertType; severity: Severity; status: AlertStatus;
  detectedAt: Date; seenAt: Date | null; title: string; description: string; detail: AlertDetail; dropPct: number;
}
export interface AnalysisFx {
  alertKey: string; causeCode: CauseCode; cause: string; confidence: string; evidence: EvidenceItem[]; explanation: string; evidenceSummary: string;
  recommendations: Recommendation[]; window: AnalysisWindow; coverage: DataCoverage; createdAt: Date;
}

const TITLES: Record<AlertType, string> = {
  output_drop: 'Sản lượng giảm bất thường', inverter_offline: 'Mất kết nối inverter', high_temperature: 'Nhiệt độ inverter cao', scheduled_maintenance: 'Bảo trì định kỳ',
};
const drop = (p: number): AlertDetail => ({ type: 'output_drop', dropPercent: p, baselineDays: 7 });
const off = (deviceCode: string, durationMinutes: number, exceeds?: boolean): AlertDetail => ({ type: 'inverter_offline', deviceCode, durationMinutes, ...(exceeds ? { exceeds } : {}) });
const temp = (deviceCode: string, temperatureC: number): AlertDetail => ({ type: 'high_temperature', deviceCode, temperatureC, thresholdC: 75 });
const pct = (p: number) => String(p).replace('.', ',');

type Row = [n: number, site: string, device: string | null, severity: Severity, status: AlertStatus, detected: [number, number, number, number], seen: [number, number, number, number] | null, detail: AlertDetail, description: string];
const ROWS: Row[] = [
  [1, 'long-an-1', 'INV-02', 'cao', 'mo', [20, 9, 24, 0], null, drop(18.7), 'Sản lượng giảm bất thường (-18,7%) so với mức trung bình 7 ngày.'],
  [2, 'binh-duong-kho-lanh', 'INV-03', 'trung_binh', 'mo', [20, 8, 57, 0], null, off('INV-03', 15, true), 'Mất kết nối inverter INV-03.'],
  [3, 'can-tho', 'INV-01', 'trung_binh', 'mo', [19, 16, 12, 0], null, temp('INV-01', 78), 'Nhiệt độ inverter cao (78°C), vượt ngưỡng khuyến nghị.'],
  [4, 'tay-ninh', null, 'thap', 'mo', [19, 10, 5, 0], [20, 8, 0, 0], { type: 'scheduled_maintenance', dueInDays: 3 }, 'Cần bảo trì định kỳ (còn 3 ngày).'],
  [5, 'long-an-1', 'INV-02', 'trung_binh', 'mo', [18, 14, 26, 0], [19, 8, 0, 0], drop(10.3), `Sản lượng giảm bất thường (-${pct(10.3)}%) so với mức trung bình 7 ngày.`],
  [6, 'binh-duong-kho-lanh', 'INV-01', 'thap', 'da_xu_ly', [18, 9, 18, 0], [18, 10, 0, 0], temp('INV-01', 72), 'Nhiệt độ inverter cao (72°C), tiệm cận ngưỡng khuyến nghị.'],
  [7, 'long-an-1', 'INV-07', 'thap', 'mo', [17, 15, 40, 0], [18, 8, 0, 0], off('INV-07', 5), 'Mất kết nối inverter INV-07.'],
  [8, 'can-tho', 'INV-02', 'thap', 'da_xu_ly', [16, 11, 7, 0], [16, 12, 0, 0], drop(6.8), `Sản lượng giảm bất thường (-${pct(6.8)}%) so với mức trung bình 7 ngày.`],
  [9, 'long-an-1', 'INV-02', 'cao', 'mo', [16, 9, 10, 0], [16, 9, 15, 0], off('INV-02', 45), 'Mất kết nối inverter INV-02 (45 phút).'],
  [10, 'binh-duong-kho-lanh', 'INV-02', 'trung_binh', 'da_xu_ly', [15, 13, 20, 0], [15, 14, 0, 0], drop(12.4), `Sản lượng giảm bất thường (-${pct(12.4)}%) so với mức trung bình 7 ngày.`],
  [11, 'can-tho', 'INV-01', 'thap', 'da_xu_ly', [15, 7, 55, 0], [15, 8, 30, 0], temp('INV-01', 76), 'Nhiệt độ inverter cao (76°C), vượt ngưỡng khuyến nghị.'],
  [12, 'tay-ninh', 'INV-01', 'thap', 'da_xu_ly', [14, 16, 30, 0], [14, 17, 0, 0], off('INV-01', 8), 'Mất kết nối inverter INV-01.'],
];
const at = (t: [number, number, number, number]) => vn(2025, 1, t[0], t[1], t[2]);

export function buildAlerts(): AlertFx[] {
  return ROWS.map(([n, siteSlug, device, severity, status, detected, seen, detail, description]) => {
    const type = detail.type;
    return {
      n, key: n === 1 ? FIXTURE_ALERT_KEY : `alert-fx-${String(n).padStart(2, '0')}`, siteSlug, device, type, severity, status,
      detectedAt: at(detected), seenAt: seen ? at(seen) : null, title: TITLES[type], description, detail, dropPct: detail.type === 'output_drop' ? detail.dropPercent : 0,
    };
  });
}

const A1_WINDOW: AnalysisWindow = { date: '2025-01-20', start: '2025-01-19T02:24:00.000Z', end: '2025-01-20T02:24:00.000Z', timezone: 'UTC+7' };
const FULL: DataCoverage = { expectedSlots: 288, currentSlots: 288, currentPct: 100, baselineDays: 7 };

const A1: Omit<AnalysisFx, 'alertKey' | 'createdAt' | 'window' | 'coverage'> = {
  causeCode: 'soiling',
  cause: 'Hiệu suất một nhóm chuỗi (string) giảm do bụi bẩn bám trên bề mặt tấm pin.',
  confidence: '0.860',
  evidenceSummary: 'AI phân tích dữ liệu sản lượng theo chuỗi, bức xạ và hình ảnh gần nhất, phát hiện nhóm chuỗi S3–S4 (khu vực phía Tây) có hiệu suất thấp hơn ~20–24% so với các chuỗi còn lại trong 24 giờ qua. Không ghi nhận lỗi phần cứng hay cảnh báo inverter.',
  explanation: 'Sản lượng toàn công trình giảm 18,7% chủ yếu do suy giảm khả năng hấp thụ bức xạ từ bụi bẩn, tập trung tại khu vực chuỗi S3–S4. Dự kiến có thể phục hồi về mức bình thường sau khi vệ sinh tấm pin.',
  recommendations: [
    { step: 1, text: 'Kiểm tra hiện trạng thực tế tại khu vực chuỗi S3–S4 (mức độ bám bụi, vật cản).' },
    { step: 2, text: 'Tổ chức vệ sinh tấm pin (ưu tiên S3–S4) trong 1–2 ngày tới.' },
    { step: 3, text: 'Theo dõi sản lượng sau vệ sinh trong 24–48 giờ để xác nhận hiệu quả (phục hồi ≥ 90% mức bình thường).' },
  ],
  evidence: [
    { key: 'inverter_energy', metric: 'Sản lượng INV-02 so với trung bình 7 ngày', baseline: 100, current: 81.3, unit: 'kWh', changePercent: -18.7, window: A1_WINDOW, coveragePct: 100 },
    { key: 'peer_energy', metric: 'Sản lượng chuỗi S3–S4 so với các chuỗi còn lại (24 giờ qua)', baseline: 100, current: 78, unit: '%', changePercent: -22, window: A1_WINDOW, coveragePct: 100, samples: 2 },
    { key: 'irradiation', metric: 'Bức xạ mặt trời tại công trình (trong mức bình thường)', baseline: 5.1, current: 5, unit: 'kWh/m²', changePercent: -2, window: A1_WINDOW, coveragePct: 100 },
    { key: 'inverter_temperature', metric: 'Nhiệt độ inverter (không ghi nhận lỗi hay cảnh báo)', baseline: 62, current: 63, unit: '°C', changePercent: 1.6, window: A1_WINDOW, coveragePct: 100 },
  ],
};

// #2-#12 (spec 6.2): [cause_code, cause, confidence, recommendation 1, recommendation 2]
const OTHERS: Record<number, [CauseCode, string, string, string, string]> = {
  2: ['undetermined', 'Mất kết nối truyền thông của inverter INV-03, chưa rõ nguyên nhân.', '0.640', 'Kiểm tra cáp mạng và bộ chuyển đổi truyền thông.', 'Khởi động lại bộ thu thập dữ liệu.'],
  3: ['thermal_derating', 'Nhiệt độ inverter vượt ngưỡng khuyến nghị do thông gió kém.', '0.780', 'Kiểm tra quạt tản nhiệt và lưu thông gió.', 'Theo dõi nhiệt độ trong 24 giờ.'],
  4: ['undetermined', 'Đến hạn bảo trì định kỳ theo kế hoạch.', '0.950', 'Lập lịch vệ sinh và kiểm tra định kỳ.', 'Chuẩn bị vật tư thay thế.'],
  5: ['low_irradiation', 'Sản lượng giảm nhẹ chủ yếu do bức xạ thấp.', '0.720', 'Đối chiếu bức xạ ngày với trung bình.', 'Theo dõi thêm 48 giờ.'],
  6: ['thermal_derating', 'Nhiệt độ inverter tiệm cận ngưỡng.', '0.690', 'Kiểm tra quạt tản nhiệt.', 'Theo dõi nhiệt độ.'],
  7: ['undetermined', 'Mất kết nối ngắn của INV-07, tự khôi phục.', '0.600', 'Theo dõi tần suất mất kết nối.', 'Kiểm tra tín hiệu truyền thông.'],
  8: ['low_irradiation', 'Sản lượng giảm nhẹ do bức xạ thấp.', '0.700', 'Đối chiếu bức xạ.', 'Theo dõi thêm.'],
  9: ['undetermined', 'INV-02 mất kết nối kéo dài, nghi lỗi cáp mạng.', '0.810', 'Kiểm tra và thay cáp mạng.', 'Kiểm tra kết nối SCADA.'],
  10: ['site_wide_loss', 'Sản lượng toàn công trình giảm nhẹ so với trung bình 7 ngày.', '0.660', 'Kiểm tra bụi bẩn và vật cản.', 'Theo dõi sản lượng.'],
  11: ['thermal_derating', 'Nhiệt độ inverter vượt ngưỡng trong giờ cao điểm.', '0.740', 'Kiểm tra thông gió.', 'Giảm tải tạm thời nếu cần.'],
  12: ['undetermined', 'Mất kết nối ngắn của INV-01.', '0.580', 'Theo dõi tần suất.', 'Kiểm tra cáp mạng.'],
};

const localDate = (d: Date) => new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

export function buildAnalyses(): AnalysisFx[] {
  return buildAlerts().map((a) => {
    const createdAt = new Date(a.detectedAt.getTime() + 6 * 60_000);
    if (a.n === 1) return { alertKey: a.key, createdAt, window: A1_WINDOW, coverage: FULL, ...A1 };
    const [causeCode, cause, confidence, r1, r2] = OTHERS[a.n];
    const date = localDate(a.detectedAt);
    const window: AnalysisWindow = { date, start: new Date(`${date}T00:00:00+07:00`).toISOString(), end: a.detectedAt.toISOString(), timezone: 'UTC+7' };
    const dev = a.device ?? 'công trình';
    const base = { window, coveragePct: 100 } as const;
    const evidence: EvidenceItem[] = a.type === 'high_temperature'
      ? [{ key: 'inverter_temperature', metric: 'Nhiệt độ inverter', baseline: 62, current: a.detail.type === 'high_temperature' ? a.detail.temperatureC : 0, unit: '°C', changePercent: null, ...base }]
      : [{ key: 'inverter_energy', metric: 'Sản lượng inverter', baseline: 100, current: a.type === 'output_drop' ? Math.round((100 - a.dropPct) * 10) / 10 : 60, unit: 'kWh', changePercent: a.type === 'output_drop' ? -a.dropPct : -40, ...base }];
    return {
      alertKey: a.key, causeCode, cause, confidence, createdAt, window, coverage: FULL, evidence,
      evidenceSummary: `Hệ thống đối chiếu dữ liệu của ${dev} trong khung ${date.split('-').reverse().join('/')} với mức trung bình 7 ngày: ${cause}`,
      explanation: `${cause} Cần đối chiếu thêm dữ liệu vận hành để xác nhận.`,
      recommendations: [{ step: 1, text: r1 }, { step: 2, text: r2 }],
    };
  });
}
