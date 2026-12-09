import type { Alert, Plant, RootCauseAnalysis } from './types';

export interface AnalysisContext { plant?: Plant }

export interface RootCauseAnalyzer {
  analyze(alert: Alert, context: AnalysisContext): Promise<RootCauseAnalysis>;
}

/** Deterministic stub; swap for an LLM-backed implementation later. */
export class StubRootCauseAnalyzer implements RootCauseAnalyzer {
  async analyze(alert: Alert, context: AnalysisContext): Promise<RootCauseAnalysis> {
    const plantName = context.plant?.name ?? 'công trình';
    const inv = alert.inverterCode ?? 'INV-02';
    return {
      alertId: alert.id,
      cause: 'Bụi bẩn tấm pin và suy giảm hiệu suất inverter',
      confidencePct: 82,
      explanation: `Sản lượng ${plantName} giảm bất thường so với mức trung bình 7 ngày, trong khi bức xạ không đổi. Hiệu suất (PR) thấp hơn ngưỡng thông thường; nhiệt độ ${inv} cao hơn các inverter còn lại.`,
      recommendedActions: [
        'Kiểm tra và vệ sinh tấm pin khu vực giảm sản lượng',
        `Soát xét ${inv}: quạt tản nhiệt, đầu nối DC, nhật ký lỗi`,
        'Tạo phiếu bảo trì và giao kỹ thuật viên trong 1–2 ngày tới',
      ],
      generatedBy: 'stub-v1',
    };
  }
}
