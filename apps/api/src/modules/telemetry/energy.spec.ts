import { changePercent, instantPrPercent, irradiationKwhM2, performanceRatioPercent, sumSiteEnergyKwh } from './energy';

describe('site energy aggregation', () => {
  it('sums INTERVAL energy of inverters only (3 inverters + a meter + a datalogger)', () => {
    const samples = [
      { deviceType: 'inverter' as const, energyIntervalKwh: 10 },
      { deviceType: 'inverter' as const, energyIntervalKwh: 12.5 },
      { deviceType: 'inverter' as const, energyIntervalKwh: 7.5 },
      { deviceType: 'meter' as const, energyIntervalKwh: 29.5 }, // same electrons again: must not be added
      { deviceType: 'datalogger' as const, energyIntervalKwh: 999 },
    ];
    expect(sumSiteEnergyKwh(samples)).toBe(30);
  });
  it('ignores non-finite values', () => {
    expect(sumSiteEnergyKwh([{ deviceType: 'inverter', energyIntervalKwh: NaN }, { deviceType: 'inverter', energyIntervalKwh: 4 }])).toBe(4);
  });
  it('the sample type has no cumulative field to sum: totals are a separate counter', () => {
    // 3 intervals of 5 kWh on a counter reading 1000, 1005, 1010 -> day energy is 15, not 3015
    const intervals = [5, 5, 5].map((e) => ({ deviceType: 'inverter' as const, energyIntervalKwh: e }));
    expect(sumSiteEnergyKwh(intervals)).toBe(15);
  });
});

describe('PR formula', () => {
  it('irradiation integrates W/m² samples: 4 x 15 min at 1000 W/m² = 1 kWh/m²', () => {
    expect(irradiationKwhM2([1000, 1000, 1000, 1000])).toBeCloseTo(1, 10);
    expect(irradiationKwhM2([0, 0, -5, NaN])).toBe(0);
  });
  it('PR = E / (kWp x H): 85 kWh on 100 kWp and 1 kWh/m² is 85 %', () => {
    expect(performanceRatioPercent(85, 100, 1)).toBeCloseTo(85, 10);
  });
  it('is null (never NaN/Infinity) at zero irradiance, zero capacity or bad input', () => {
    for (const [e, cap, h] of [[50, 100, 0], [0, 100, 0], [50, 0, 1], [50, -1, 1], [NaN, 100, 1], [50, Infinity, 1], [50, 100, NaN], [-1, 100, 1]]) {
      expect(performanceRatioPercent(e, cap, h)).toBeNull();
    }
    expect(Number.isFinite(performanceRatioPercent(0, 100, 1) as number)).toBe(true); // 0 kWh with sun is a real 0 %
  });
  it('instantaneous PR is null in the dark and below 20 W/m²', () => {
    expect(instantPrPercent(0, 100, 0)).toBeNull();
    expect(instantPrPercent(5, 100, 19.9)).toBeNull();
    expect(instantPrPercent(Infinity, 100, 500)).toBeNull();
    expect(instantPrPercent(40, 100, 500)).toBeCloseTo(80, 10);
  });
  it('changePercent is null for a zero base', () => {
    expect(changePercent(10, 0)).toBeNull();
    expect(changePercent(110, 100)).toBeCloseTo(10, 10);
  });
});
