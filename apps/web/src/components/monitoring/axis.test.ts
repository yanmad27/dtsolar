import { describe, expect, it } from 'vitest';
import { dayAxis, powerUnitOf, toUnit } from './axis';

describe('dayAxis', () => {
  it('keeps design 06 for NM ĐMT Long An 1 (86,24 MWp, data max ~61): 0–80 step 10', () => {
    expect(dayAxis(61, 86.24)).toEqual({ yMax: 80, yTickStep: 10 });
    expect(dayAxis(61.9, 86.24)).toEqual({ yMax: 80, yTickStep: 10 });
  });
  it('scales to a 200 kWp site (peak ~150 kW)', () => {
    const a = dayAxis(150, 200, 'kW');
    expect(a.yMax).toBeGreaterThanOrEqual(150);
    expect(a.yMax / a.yTickStep).toBeLessThanOrEqual(8);
    expect(a).toEqual({ yMax: 200, yTickStep: 50 });
  });
  it('falls back to capacity when the day has no data', () => {
    expect(dayAxis(0, 200, 'kW')).toEqual({ yMax: 200, yTickStep: 50 });
    expect(dayAxis(Number.NaN, 0).yMax).toBeGreaterThan(0);
  });
  it('never clips and handles fractions', () => {
    for (const m of [0.05, 0.9, 3.3, 12, 99, 450, 1234]) {
      const a = dayAxis(m, m * 2, 'kW');
      expect(a.yMax).toBeGreaterThanOrEqual(m);
      expect(a.yMax / a.yTickStep).toBeLessThanOrEqual(8.0001);
    }
    expect(dayAxis(0.05, 1)).toEqual({ yMax: 0.1, yTickStep: 0.1 }); // MWp: never finer than the 0,1 label precision
    expect(dayAxis(0.2, 1, 'kW')).toEqual({ yMax: 1, yTickStep: 1 });
  });
});

describe('power unit', () => {
  it('uses kW below 1 MWp', () => {
    expect(powerUnitOf(999)).toBe('kW');
    expect(powerUnitOf(1000)).toBe('MWp');
    expect(toUnit(61000, 'MWp')).toBe(61);
    expect(toUnit(150, 'kW')).toBe(150);
  });
});
