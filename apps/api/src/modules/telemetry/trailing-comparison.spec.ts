import { compareWithTrailing, MIN_BASELINE_DAYS } from './trailing-comparison';
import { createSimulator, type SimSite } from './sim-model';
import { addDays, slotsOfDay } from './time';

const inv = { id: '1', type: 'inverter' as const, ratedKw: 100 };
const site: SimSite = { id: '9', capacityKwp: 100, devices: [inv], profile: 'normal', dropPercent: 18, anchorDate: null };
const DAY = '2026-06-15';
const sim = createSimulator(site);
const samples = (from: string, to: string, keep: (d: string, slot: number) => boolean = () => true) => {
  const out: { at: Date; kwh: number }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) sim.deviceDay(inv, d).forEach((p, i) => { if (keep(d, i)) out.push({ at: slotsOfDay(d)[i], kwh: p.energyIntervalKwh }); });
  return out;
};
const END = new Date(slotsOfDay(DAY)[52].getTime() + 1000);

describe('trailing comparison coverage (missing data is never a drop)', () => {
  it('full data -> ok, ~0 % on a healthy day', () => {
    const r = compareWithTrailing(samples(addDays(DAY, -8), DAY), DAY, END);
    expect(r.status).toBe('ok');
    expect(Math.abs(r.changePercent as number)).toBeLessThan(10);
    expect(r).toMatchObject({ expectedSlots: 53, currentSlots: 53, baselineDays: 7 });
  });
  it('absent current day -> unavailable (not -100 %)', () => {
    const r = compareWithTrailing(samples(addDays(DAY, -8), addDays(DAY, -1)), DAY, END);
    expect(r).toMatchObject({ status: 'unavailable', reason: 'current_incomplete', changePercent: null, currentSlots: 0 });
  });
  it('partial current day (half the expected slots) -> unavailable', () => {
    const r = compareWithTrailing(samples(addDays(DAY, -8), DAY, (d, i) => d !== DAY || i < 25), DAY, END);
    expect(r).toMatchObject({ status: 'unavailable', reason: 'current_incomplete', changePercent: null });
  });
  it('the same elapsed window is compared: a day in progress is covered up to its cut-off', () => {
    const noon = slotsOfDay(DAY)[28];
    const r = compareWithTrailing(samples(addDays(DAY, -8), DAY, (d, i) => d !== DAY || i <= 28), DAY, noon);
    expect(r.status).toBe('ok');
    expect(r.expectedSlots).toBe(29);
  });
  it('before the first slot there is nothing to compare', () => {
    expect(compareWithTrailing(samples(addDays(DAY, -8), DAY), DAY, new Date(slotsOfDay(DAY)[0].getTime() - 3_600_000))).toMatchObject({ status: 'unavailable', reason: 'no_expected_slots' });
  });
  it('absent or partial baseline -> unavailable', () => {
    expect(compareWithTrailing(samples(DAY, DAY), DAY, END)).toMatchObject({ status: 'unavailable', reason: 'baseline_incomplete', baselineDays: 0 });
    const few = compareWithTrailing(samples(addDays(DAY, -8), DAY, (d) => d === DAY || d >= addDays(DAY, -(MIN_BASELINE_DAYS - 1))), DAY, END);
    expect(few).toMatchObject({ status: 'unavailable', reason: 'baseline_incomplete', baselineDays: MIN_BASELINE_DAYS - 1 });
    const halfDays = compareWithTrailing(samples(addDays(DAY, -8), DAY, (d, i) => d === DAY || i < 20), DAY, END); // all 7 baseline days half-covered
    expect(halfDays).toMatchObject({ status: 'unavailable', reason: 'baseline_incomplete', baselineDays: 0 });
  });
  it('a baseline day with a few missing slots (>= 90 % covered) still counts', () => {
    const r = compareWithTrailing(samples(addDays(DAY, -8), DAY, (d, i) => d === DAY || i % 20 !== 3), DAY, END);
    expect(r.baselineDays).toBe(7);
    expect(r.status).toBe('ok');
  });
  it('missing peak slots today never create a false drop (only matched slots are compared)', () => {
    const peak = [22, 23, 24, 25]; // 4 of 53 slots around noon: 92 % coverage, ~15 % of the day's energy
    const r = compareWithTrailing(samples(addDays(DAY, -8), DAY, (d, i) => d !== DAY || !peak.includes(i)), DAY, END);
    expect(r.status).toBe('ok');
    expect(Math.abs(r.changePercent as number)).toBeLessThan(10); // an unmatched sum would read about -15 % or worse
    const naive = samples(addDays(DAY, -8), DAY, (d, i) => d !== DAY || !peak.includes(i)).filter((x) => x.at >= slotsOfDay(DAY)[0]).reduce((t, x) => t + x.kwh, 0);
    expect(naive).toBeLessThan(r.currentKwh + r.trailingAvgKwh); // sanity: the data really is short at peak
  });
  it('a baseline day that misses other slots is compared on the same slots too', () => {
    const r = compareWithTrailing(samples(addDays(DAY, -8), DAY, (d, i) => !(d === addDays(DAY, -3) && [24, 25, 26, 27].includes(i))), DAY, END);
    expect(r.status).toBe('ok');
    expect(Math.abs(r.changePercent as number)).toBeLessThan(10);
  });
});
