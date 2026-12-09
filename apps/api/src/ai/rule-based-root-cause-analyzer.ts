import { Injectable } from '@nestjs/common';
import {
  ALERT_TYPE_LABELS, EVIDENCE_LABELS, SOILING_CAUSE_LABEL, type CauseCode, type EvidenceItem, type MeasurementInput, type Recommendation, type RootCauseInput, type RootCauseResult,
} from '@dt/shared';
import type { RootCauseAnalyzer } from './root-cause-analyzer';

export const RULES_ANALYZER_VERSION = 'rules-v1';
/** Version of the generic result returned for alert types that are seed-authored (no telemetry rule): their texts are authored by the seed. */
export const FIXTURE_ANALYZER_VERSION = 'fixture-v1';
/** Rule thresholds (percent / degrees C). */
export const IRRADIATION_DROP_PERCENT = 10;
export const PEER_DROP_PERCENT = 10;
export const TEMPERATURE_RISE_C = 8;
/** Coverage (%) of the weakest evidence series below which the explanation says so. */
export const LOW_COVERAGE_PERCENT = 95;

/** vi-VN number: `1.234,5`. */
export function formatVi(n: number, digits = 1): string {
  const [int, frac] = Math.abs(n).toFixed(digits).split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${n < 0 && Number(n.toFixed(digits)) !== 0 ? '-' : ''}${grouped}${frac ? `,${frac}` : ''}`;
}

const pct = (m: MeasurementInput | undefined): number | null => (m && m.baseline !== 0 ? ((m.current - m.baseline) / m.baseline) * 100 : null);

const CAUSES: Record<CauseCode, { label: string; base: number }> = {
  soiling: { label: SOILING_CAUSE_LABEL, base: 0.7 },
  low_irradiation: { label: 'Bức xạ mặt trời thấp hơn bình thường (thời tiết)', base: 0.8 },
  site_wide_loss: { label: 'Suy giảm sản lượng trên toàn công trình', base: 0.6 },
  thermal_derating: { label: 'Inverter quá nhiệt, giảm công suất do nhiệt', base: 0.85 },
  inverter_string_loss: { label: 'Suy giảm cục bộ tại inverter hoặc chuỗi PV (bụi bẩn, che bóng, lỗi chuỗi)', base: 0.65 },
  undetermined: { label: 'Chưa xác định được nguyên nhân', base: 0.3 },
};

/**
 * Deterministic rule engine (no LLM). Reads the measured series (inverter energy, peer energy, irradiation, inverter
 * temperature) and picks the first matching rule; confidence = rule base x weakest evidence coverage, reduced further when
 * the corroborating series are missing. The explanation is assembled from the evidence numbers only.
 */
@Injectable()
export class RuleBasedRootCauseAnalyzer implements RootCauseAnalyzer {
  async analyze(input: RootCauseInput): Promise<RootCauseResult> {
    if (input.alertType !== 'output_drop') return genericAnalysis(input);
    if (!input.device) throw new Error('device is required for output_drop');
    const by = (k: MeasurementInput['key']) => input.measurements.find((m) => m.key === k);
    const energy = by('inverter_energy');
    if (!energy) throw new Error('inverter_energy measurement is required');
    const peers = by('peer_energy');
    const irr = by('irradiation');
    const temp = by('inverter_temperature');
    const dE = pct(energy) as number; // negative = drop
    const dPeers = pct(peers);
    const dIrr = pct(irr);
    const dTemp = temp ? temp.current - temp.baseline : null;

    const peersDropped = dPeers !== null && dPeers <= -PEER_DROP_PERCENT;
    const irrDropped = dIrr !== null && dIrr <= -IRRADIATION_DROP_PERCENT;
    const hotter = dTemp !== null && dTemp >= TEMPERATURE_RISE_C;

    let code: CauseCode;
    if (irrDropped && (peersDropped || peers === undefined)) code = 'low_irradiation';
    else if (peersDropped) code = 'site_wide_loss';
    else if (hotter) code = 'thermal_derating';
    else if (peers !== undefined || irr !== undefined) code = 'inverter_string_loss';
    else code = 'undetermined';

    // Corroboration: how many of the three context series exist. Missing ones cost confidence (stated below).
    const context = [peers, irr, temp].filter(Boolean).length;
    const missing = 3 - context;
    const minCoverage = Math.min(...input.measurements.map((m) => m.coveragePct), input.coverage.currentPct);
    const confidence = Math.max(0, Math.min(0.99, Math.round(CAUSES[code].base * (minCoverage / 100) * (1 - 0.1 * missing) * 100) / 100));

    const evidence: EvidenceItem[] = input.measurements.map((m) => ({
      key: m.key, metric: EVIDENCE_LABELS[m.key], baseline: m.baseline, current: m.current, unit: m.unit,
      changePercent: m.baseline !== 0 ? ((m.current - m.baseline) / m.baseline) * 100 : null,
      window: input.window, coveragePct: m.coveragePct, ...(m.samples !== undefined ? { samples: m.samples } : {}),
    }));

    const dev = input.device.code;
    const parts: string[] = [
      `Sản lượng ${dev} đạt ${formatVi(energy.current, 1)} ${energy.unit}, thấp hơn ${formatVi(Math.abs(dE), 1)} % so với mức trung bình ${formatVi(energy.baseline, 1)} ${energy.unit} của các ngày trước cùng khung giờ.`,
    ];
    if (peers && dPeers !== null) parts.push(`Các inverter còn lại của công trình ${dPeers <= -PEER_DROP_PERCENT ? 'cũng giảm' : 'không giảm đáng kể (thay đổi'} ${formatVi(dPeers, 1)} %${dPeers <= -PEER_DROP_PERCENT ? '' : ')'}.`);
    if (irr && dIrr !== null) parts.push(`Bức xạ ${dIrr < 0 ? 'giảm' : 'thay đổi'} ${formatVi(Math.abs(dIrr), 1)} % (${formatVi(irr.current, 2)} so với ${formatVi(irr.baseline, 2)} ${irr.unit}).`);
    if (temp && dTemp !== null) parts.push(`Nhiệt độ ${dev} ${formatVi(temp.current, 1)} ${temp.unit}, ${dTemp >= 0 ? 'cao hơn' : 'thấp hơn'} ${formatVi(Math.abs(dTemp), 1)} ${temp.unit} so với mức thường ngày ${formatVi(temp.baseline, 1)} ${temp.unit}.`);
    const evidenceSummary = `${parts.join(' ')} Dữ liệu mô phỏng.`;
    parts.push(`Kết luận: ${CAUSES[code].label}.`);
    if (missing > 0) parts.push('Thiếu dữ liệu đối chiếu nên độ tin cậy được giảm.');
    if (minCoverage < LOW_COVERAGE_PERCENT) parts.push(`Độ phủ dữ liệu thấp (${formatVi(minCoverage, 1)} %) nên độ tin cậy được giảm.`);
    parts.push(`Độ tin cậy ${formatVi(confidence * 100, 0)} %.`);
    parts.push('Dữ liệu mô phỏng.');

    return { causeCode: code, cause: CAUSES[code].label, evidenceSummary, confidence, evidence, explanation: parts.join(' '), recommendations: recommendationsFor(code, dev), analyzerVersion: RULES_ANALYZER_VERSION };
  }
}

/** Alert types without a telemetry rule (offline, temperature, scheduled maintenance): a fixed, honest generic analysis. The seed authors the real texts. */
function genericAnalysis(input: RootCauseInput): RootCauseResult {
  const label = ALERT_TYPE_LABELS[input.alertType];
  const where = input.device ? `${input.device.code} tại ${input.site.name}` : input.site.name;
  const explanation = `Cảnh báo "${label}" của ${where} được ghi nhận từ hệ thống giám sát. Chưa có phân tích chuyên sâu cho loại cảnh báo này nên nguyên nhân chưa được xác định. Dữ liệu mô phỏng.`;
  return {
    causeCode: 'undetermined', cause: CAUSES.undetermined.label, evidenceSummary: explanation, confidence: CAUSES.undetermined.base, evidence: [], explanation,
    recommendations: recommendationsFor('undetermined', input.device?.code ?? input.site.name), analyzerVersion: FIXTURE_ANALYZER_VERSION,
  };
}

function recommendationsFor(code: CauseCode, dev: string): Recommendation[] {
  const texts: Record<CauseCode, string[]> = {
    soiling: [
      `Kiểm tra mức độ bám bụi và vật cản trên các dãy tấm pin của ${dev}.`,
      'Tổ chức vệ sinh tấm pin trong 1–2 ngày tới.',
      'Theo dõi sản lượng sau vệ sinh trong 24–48 giờ để xác nhận phục hồi.',
    ],
    thermal_derating: [
      `Kiểm tra quạt tản nhiệt, khe thông gió và bộ lọc bụi của ${dev}.`,
      `Soát xét nhật ký lỗi, cảnh báo nhiệt độ và đầu nối DC của ${dev}.`,
      `Tạo phiếu bảo trì và giao kỹ thuật viên kiểm tra ${dev} tại hiện trường.`,
    ],
    low_irradiation: [
      'Đối chiếu với dự báo thời tiết và bức xạ thực đo của công trình.',
      'Theo dõi thêm một chu kỳ phát hiện để xác nhận sản lượng phục hồi khi bức xạ trở lại bình thường.',
      'Chỉ tạo phiếu bảo trì nếu sản lượng vẫn thấp khi bức xạ đã bình thường.',
    ],
    site_wide_loss: [
      'Kiểm tra giới hạn công suất phát lên lưới và trạng thái lưới của công trình.',
      'Kiểm tra bụi bẩn, che bóng hoặc sự cố diện rộng trên các dãy tấm pin.',
      'Tạo phiếu bảo trì cấp công trình và giao kỹ thuật viên khảo sát.',
    ],
    inverter_string_loss: [
      `Kiểm tra từng chuỗi PV của ${dev}: điện áp, dòng điện và cầu chì chuỗi.`,
      'Kiểm tra và vệ sinh tấm pin khu vực giảm sản lượng, loại trừ che bóng cục bộ.',
      `Tạo phiếu bảo trì và giao kỹ thuật viên rà soát ${dev}.`,
    ],
    undetermined: [
      'Bổ sung dữ liệu bức xạ và nhiệt độ rồi chạy lại phân tích.',
      `Kiểm tra trực tiếp trạng thái và nhật ký lỗi của ${dev}.`,
      'Tạo phiếu bảo trì để kỹ thuật viên xác minh tại hiện trường.',
    ],
  };
  return texts[code].map((text, i) => ({ step: i + 1, text }));
}
