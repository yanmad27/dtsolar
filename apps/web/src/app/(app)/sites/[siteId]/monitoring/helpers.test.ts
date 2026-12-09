import { describe, expect, it } from 'vitest';
import { fmt, fmtDelta, fmtEnergy, shiftDate, toChartRows } from './helpers';

describe('monitoring helpers', () => {
  it('renders null energy as an em dash, never 0', () => {
    expect(fmtEnergy(null)).toBe('—');
    expect(fmtEnergy(undefined)).toBe('—');
    expect(fmt(null, 'kW')).toBe('—');
    expect(fmtEnergy(0)).toBe('0,0 kWh');
  });
  it('formats vi-VN numbers and units', () => {
    expect(fmtEnergy(1250.5)).toBe('1,25 MWh');
    expect(fmtEnergy(405.8)).toBe('405,8 kWh');
    expect(fmt(52.6, '°C')).toBe('52,6 °C');
  });
  it('formats deltas with sign', () => {
    expect(fmtDelta(6.2)).toBe('+6,2%');
    expect(fmtDelta(-15)).toBe('-15,0%');
    expect(fmtDelta(null)).toBeNull();
  });
  it('shifts dates by range', () => {
    expect(shiftDate('2025-03-01', 'day', -1)).toBe('2025-02-28');
    expect(shiftDate('2025-03-31', 'month', -1)).toBe('2025-02-28');
    expect(shiftDate('2025-01-15', 'month', -1)).toBe('2024-12-15');
    expect(shiftDate('2024-02-29', 'year', 1)).toBe('2025-02-28');
  });
  it('keeps null power in chart rows', () => {
    const rows = toChartRows([{ at: 'x', label: '05:00', powerKw: null, energyKwh: 0, irradianceWm2: null, prPercent: null }]);
    expect(rows[0].powerKw).toBeNull();
  });
});

describe('chart mapping', () => {
  it('preserves irradiance, energy and label per point', () => {
    const rows = toChartRows([
      { at: 'a', label: '12:00', powerKw: 61.2, energyKwh: 15.3, irradianceWm2: 728, prPercent: 78.4 },
      { at: 'b', label: '12:15', powerKw: null, energyKwh: 0, irradianceWm2: null, prPercent: null },
    ]);
    expect(rows[0]).toEqual({ label: '12:00', powerKw: 61.2, irradianceWm2: 728, energyKwh: 15.3 });
    expect(rows[1].irradianceWm2).toBeNull();
    expect(rows[1].energyKwh).toBe(0);
  });
});
