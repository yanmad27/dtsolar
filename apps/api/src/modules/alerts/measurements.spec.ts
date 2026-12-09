import { severityForDrop } from '@dt/shared';
import { addDays, slotsOfDay } from '../telemetry/time';
import { classifyDrop } from './alert-mapper';
import { measureSeries, type SeriesPoint } from './measurements';

const DAY = '2026-06-15';
const END = new Date(slotsOfDay(DAY)[52].getTime() + 1000);
const series = (value: (d: string, i: number) => number, keep: (d: string, i: number) => boolean = () => true): SeriesPoint[] => {
  const out: SeriesPoint[] = [];
  for (let d = addDays(DAY, -8); d <= DAY; d = addDays(d, 1)) slotsOfDay(d).forEach((at, i) => { if (keep(d, i)) out.push({ at, v: value(d, i) }); });
  return out;
};

describe('severityForDrop', () => {
  it('>= 25 cao, 15-25 trung_binh, below thap', () => {
    expect([30, 25, 24.99, 18.7, 15, 14.99].map(severityForDrop)).toEqual(['cao', 'cao', 'trung_binh', 'trung_binh', 'trung_binh', 'thap']);
  });
});

describe('measureSeries', () => {
  it('mean: current vs trailing mean of the same slots', () => {
    const r = measureSeries(series((d) => (d === DAY ? 60 : 50)), DAY, END, 'mean');
    expect(r).toMatchObject({ current: 60, baseline: 50, coveragePct: 100, baselineDays: 7 });
  });
  it('sum over the elapsed slots only', () => {
    const r = measureSeries(series((d) => (d === DAY ? 2 : 1)), DAY, slotsOfDay(DAY)[9], 'sum');
    expect(r).toMatchObject({ current: 20, baseline: 10 });
  });
  it('missing data is no evidence (null), not zero', () => {
    expect(measureSeries(series(() => 1, (d) => d !== DAY), DAY, END, 'mean')).toBeNull();
    expect(measureSeries(series(() => 1, (d, i) => d === DAY || i < 10), DAY, END, 'mean')).toBeNull();
    expect(measureSeries([], DAY, END, 'sum')).toBeNull();
  });
  it('coverage reports the matched share when some slots are missing', () => {
    const r = measureSeries(series(() => 1, (d, i) => i % 20 !== 3), DAY, END, 'mean');
    expect(r?.coveragePct).toBeGreaterThanOrEqual(90);
    expect(r?.coveragePct).toBeLessThan(100);
  });
});

describe('classifyDrop (raw values decide, rounding is for storage)', () => {
  it('14.996 % is below a 15 % threshold even though it stores as 15.00', () => {
    expect(classifyDrop(-14.996, 15)).toMatchObject({ breach: false, dropPct: 15 });
    expect(classifyDrop(-15, 15).breach).toBe(true);
    expect(classifyDrop(-15.0001, 15)).toMatchObject({ breach: true, severity: 'trung_binh' });
  });
  it('24.999 % is trung_binh although it stores as 25.00; 25 % and 25.001 % are cao', () => {
    expect(classifyDrop(-24.999, 15)).toMatchObject({ severity: 'trung_binh', dropPct: 25 });
    expect(classifyDrop(-25, 15).severity).toBe('cao');
    expect(classifyDrop(-25.001, 15).severity).toBe('cao');
  });
  it('a lowered threshold gives thap below 15 %', () => {
    expect(classifyDrop(-10, 5)).toMatchObject({ breach: true, severity: 'thap' });
  });
});
