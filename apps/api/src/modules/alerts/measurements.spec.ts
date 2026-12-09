import { severityForDrop } from '@dt/shared';
import { addDays, slotsOfDay } from '../telemetry/time';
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
