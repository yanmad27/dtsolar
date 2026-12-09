import type { MeasurementInput, RootCauseInput } from '@dt/shared';
import { formatVi, RuleBasedRootCauseAnalyzer } from './rule-based-root-cause-analyzer';

const window = { date: '2026-06-15', start: '2026-06-14T17:00:00.000Z', end: '2026-06-15T09:00:00.000Z', timezone: 'UTC+7' as const };
const energy = (baseline: number, current: number, coveragePct = 100): MeasurementInput => ({ key: 'inverter_energy', baseline, current, unit: 'kWh', coveragePct });
const peers = (change: number): MeasurementInput => ({ key: 'peer_energy', baseline: 1000, current: 1000 * (1 + change / 100), unit: 'kWh', coveragePct: 100, samples: 2 });
const irr = (change: number): MeasurementInput => ({ key: 'irradiation', baseline: 6.5, current: Math.round(6.5 * (1 + change / 100) * 100) / 100, unit: 'kWh/m²', coveragePct: 100 });
const temp = (delta: number): MeasurementInput => ({ key: 'inverter_temperature', baseline: 48, current: 48 + delta, unit: '°C', coveragePct: 100 });
const input = (measurements: MeasurementInput[], coveragePct = 100): RootCauseInput => ({
  alertId: '7', alertType: 'output_drop', site: { name: 'NM Long An 1', slug: 'long-an-1' }, device: { code: 'INV-02', model: null }, window,
  coverage: { expectedSlots: 46, currentSlots: Math.round(0.46 * coveragePct), currentPct: coveragePct, baselineDays: 7 }, measurements,
});
const a = new RuleBasedRootCauseAnalyzer();

describe('RuleBasedRootCauseAnalyzer', () => {
  it('formats numbers as vi-VN', () => {
    expect(formatVi(18.7)).toBe('18,7');
    expect(formatVi(9172.575, 1)).toBe('9.172,6');
    expect(formatVi(-0.04, 1)).toBe('0,0');
  });

  it('hot inverter, healthy peers, stable irradiation -> thermal derating with evidence + >= 3 numbered steps', async () => {
    const r = await a.analyze(input([energy(9172.6, 7457.3), peers(-0.4), irr(-0.3), temp(16)]));
    expect(r.causeCode).toBe('thermal_derating');
    expect(r.confidence).toBeGreaterThan(0.8);
    expect(r.analyzerVersion).toBe('rules-v1');
    expect(r.evidence.map((e) => e.key)).toEqual(['inverter_energy', 'peer_energy', 'irradiation', 'inverter_temperature']);
    expect(r.evidence[0]).toMatchObject({ unit: 'kWh', baseline: 9172.6, current: 7457.3, window, coveragePct: 100 });
    expect(r.evidence[0].changePercent).toBeCloseTo(-18.7, 1);
    expect(r.recommendations.length).toBeGreaterThanOrEqual(3);
    expect(r.recommendations.map((x) => x.step)).toEqual(r.recommendations.map((_, i) => i + 1));
  });

  it('irradiation also dropped -> weather, not a fault', async () => {
    expect((await a.analyze(input([energy(1000, 800), peers(-20), irr(-20), temp(1)]))).causeCode).toBe('low_irradiation');
  });
  it('all peers dropped with normal irradiation -> site-wide loss', async () => {
    expect((await a.analyze(input([energy(1000, 800), peers(-20), irr(0), temp(1)]))).causeCode).toBe('site_wide_loss');
  });
  it('only this inverter dropped, not hotter -> local string loss; no context at all -> undetermined with low confidence', async () => {
    expect((await a.analyze(input([energy(1000, 800), peers(0), irr(0), temp(1)]))).causeCode).toBe('inverter_string_loss');
    const u = await a.analyze(input([energy(1000, 800)]));
    expect(u.causeCode).toBe('undetermined');
    expect(u.confidence).toBeLessThan(0.3);
    expect(u.explanation).toContain('Thiếu dữ liệu đối chiếu');
  });

  it('low coverage lowers the confidence and says so; full coverage does not', async () => {
    const full = await a.analyze(input([energy(1000, 800), peers(0), irr(0), temp(16)]));
    const low = await a.analyze(input([energy(1000, 800, 90.2), peers(0), irr(0), temp(16)], 90.2));
    expect(low.confidence).toBeLessThan(full.confidence);
    expect(low.explanation).toContain('Độ phủ dữ liệu thấp (90,2 %)');
    expect(full.explanation).not.toContain('Độ phủ dữ liệu thấp');
  });

  it('is deterministic', async () => {
    const i = input([energy(1000, 800), peers(0), irr(0), temp(16)]);
    expect(await a.analyze(i)).toEqual(await a.analyze(i));
  });

  it('every number in the explanation comes from the measured evidence (or its derived change / confidence / coverage)', async () => {
    for (const ms of [[energy(9172.575, 7457.303), peers(-0.4), irr(-0.3), temp(15.7)], [energy(1000, 800, 91.3), peers(-20), irr(-20), temp(1)], [energy(1000, 800)]]) {
      const i = input(ms, ms[0].coveragePct);
      const r = await a.analyze(i);
      const allowed = new Set<string>();
      for (const m of ms) {
        for (const d of [0, 1, 2, 3]) for (const v of [m.baseline, m.current, Math.abs(m.current - m.baseline), m.baseline ? Math.abs(((m.current - m.baseline) / m.baseline) * 100) : 0, m.coveragePct]) allowed.add(formatVi(v, d));
      }
      allowed.add(formatVi(r.confidence * 100, 0));
      const text = r.explanation.split(i.device!.code).join('');
      const nums = text.match(/\d{1,3}(?:\.\d{3})*(?:,\d+)?/g) ?? [];
      expect(nums.length).toBeGreaterThan(0);
      for (const n of nums) expect(allowed).toContain(n);
    }
  });
});
