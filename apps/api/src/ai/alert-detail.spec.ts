import { ALERT_TYPE_LABELS, formatAlertDetail, formatAlertTypeWithDetail, type AlertDetail } from '@dt/shared';
import { FIXTURE_ANALYZER_VERSION, RuleBasedRootCauseAnalyzer } from './rule-based-root-cause-analyzer';

describe('formatAlertDetail (shared, vi-VN)', () => {
  it('formats the four screen-02 examples', () => {
    expect(formatAlertTypeWithDetail('output_drop', { type: 'output_drop', dropPercent: 18.7, baselineDays: 7 })).toBe('Sản lượng giảm (−18,7% so với TB 7 ngày)');
    expect(formatAlertTypeWithDetail('inverter_offline', { type: 'inverter_offline', deviceCode: 'INV-03', durationMinutes: 15, exceeds: true })).toBe('Mất kết nối inverter (INV-03, > 15 phút)');
    expect(formatAlertTypeWithDetail('high_temperature', { type: 'high_temperature', temperatureC: 78, thresholdC: 75 })).toBe('Nhiệt độ cao (78°C, vượt ngưỡng)');
    expect(formatAlertTypeWithDetail('scheduled_maintenance', { type: 'scheduled_maintenance', dueInDays: 3 })).toBe('Bảo trì định kỳ (còn 3 ngày)');
  });
  it('covers the other fixture variants and defaults', () => {
    expect(formatAlertDetail({ type: 'inverter_offline', deviceCode: 'INV-07', durationMinutes: 5 })).toBe('INV-07, 5 phút');
    expect(formatAlertDetail({ type: 'high_temperature', deviceCode: 'INV-01', temperatureC: 72, thresholdC: 75 })).toBe('72°C, tiệm cận ngưỡng');
    expect(formatAlertDetail({ type: 'output_drop', dropPercent: 10.3 })).toBe('−10,3% so với TB 7 ngày');
    expect(formatAlertDetail({ type: 'output_drop', dropPercent: 1234.5, baselineDays: 5 })).toBe('−1.234,5% so với TB 5 ngày');
    expect(formatAlertTypeWithDetail('output_drop', null)).toBe(ALERT_TYPE_LABELS.output_drop);
    const exhaustive: AlertDetail['type'][] = ['output_drop', 'inverter_offline', 'high_temperature', 'scheduled_maintenance'];
    expect(exhaustive.map((t) => ALERT_TYPE_LABELS[t])).toEqual(['Sản lượng giảm', 'Mất kết nối inverter', 'Nhiệt độ cao', 'Bảo trì định kỳ']);
  });
});

describe('RuleBasedRootCauseAnalyzer: non-output_drop types', () => {
  it('returns a generic fixture-v1 analysis, also for a site-level alert (no device)', async () => {
    const r = await new RuleBasedRootCauseAnalyzer().analyze({
      alertId: '1', alertType: 'scheduled_maintenance', site: { name: 'Trang trại Tây Ninh', slug: 'tay-ninh' }, device: null,
      window: { date: '2025-01-19', start: 'a', end: 'b', timezone: 'UTC+7' }, coverage: { expectedSlots: 0, currentSlots: 0, currentPct: 0, baselineDays: 0 }, measurements: [],
    });
    expect(r.analyzerVersion).toBe(FIXTURE_ANALYZER_VERSION);
    expect(r.evidenceSummary.length).toBeGreaterThan(0);
    expect(r.recommendations.length).toBeGreaterThanOrEqual(3);
    expect(r.evidenceSummary).toContain('Trang trại Tây Ninh');
  });
});
