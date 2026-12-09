import { resolvePeriod } from '../monitoring/monitoring.service';
import { addDays, isValidDate, localDateOf, localDayStart, localHHmm, monthEnd, monthStart, slotsOfDay, SLOTS_PER_DAY, yearEnd, yearStart } from './time';

describe('UTC+7 buckets (storage UTC)', () => {
  it('16:59:59Z is still the same local day, 17:00:00Z is the next one', () => {
    expect(localDateOf(new Date('2026-03-10T16:59:59Z'))).toBe('2026-03-10');
    expect(localDateOf(new Date('2026-03-10T17:00:00Z'))).toBe('2026-03-11');
    expect(localDateOf(new Date('2026-03-10T16:59:00Z'))).toBe('2026-03-10');
    expect(localDateOf(new Date('2026-03-10T17:00:00Z'))).toBe('2026-03-11');
  });
  it('month edge: 2026-02-28 17:00Z is 01/03 local, 16:59Z is still February', () => {
    expect(localDateOf(new Date('2026-02-28T16:59:59Z'))).toBe('2026-02-28');
    expect(localDateOf(new Date('2026-02-28T17:00:00Z'))).toBe('2026-03-01');
    expect(localDateOf(new Date('2028-02-28T17:00:00Z'))).toBe('2028-02-29'); // leap year
  });
  it('year edge: 2025-12-31 17:00Z is 2026-01-01 local', () => {
    expect(localDateOf(new Date('2025-12-31T16:59:59Z'))).toBe('2025-12-31');
    expect(localDateOf(new Date('2025-12-31T17:00:00Z'))).toBe('2026-01-01');
  });
  it('a local day starts at 17:00Z of the day before', () => {
    expect(localDayStart('2026-03-11').toISOString()).toBe('2026-03-10T17:00:00.000Z');
    expect(localDayStart('2026-01-01').toISOString()).toBe('2025-12-31T17:00:00.000Z');
  });
  it('stored curve: 53 slots, 05:00..18:00 local = 22:00Z (prev day)..11:00Z', () => {
    const s = slotsOfDay('2026-03-11');
    expect(s).toHaveLength(SLOTS_PER_DAY);
    expect(SLOTS_PER_DAY).toBe(53);
    expect(s[0].toISOString()).toBe('2026-03-10T22:00:00.000Z');
    expect(s[52].toISOString()).toBe('2026-03-11T11:00:00.000Z');
    expect(localHHmm(s[0])).toBe('05:00');
    expect(localHHmm(s[52])).toBe('18:00');
    expect(s.every((t) => localDateOf(t) === '2026-03-11')).toBe(true);
  });
  it('month/year helpers', () => {
    expect(monthStart('2026-02-17')).toBe('2026-02-01');
    expect(monthEnd('2026-02-17')).toBe('2026-02-28');
    expect(monthEnd('2028-02-17')).toBe('2028-02-29');
    expect(monthEnd('2026-12-01')).toBe('2026-12-31');
    expect(yearStart('2026-06-30')).toBe('2026-01-01');
    expect(yearEnd('2026-06-30')).toBe('2026-12-31');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('validates real calendar dates', () => {
    expect(isValidDate('2026-02-29')).toBe(false);
    expect(isValidDate('2028-02-29')).toBe(true);
    expect(isValidDate('2026-13-01')).toBe(false);
    expect(isValidDate('abc')).toBe(false);
  });
});

describe('resolvePeriod (range + date)', () => {
  const today = '2026-12-09';
  it('defaults to today and normalises keys', () => {
    expect(resolvePeriod('day', undefined, today)).toMatchObject({ key: '2026-12-09', from: '2026-12-09', to: '2026-12-09' });
    expect(resolvePeriod('month', undefined, today)).toMatchObject({ key: '2026-12', from: '2026-12-01', to: '2026-12-31' });
    expect(resolvePeriod('month', '2026-02', today)).toMatchObject({ key: '2026-02', to: '2026-02-28' });
    expect(resolvePeriod('month', '2026-02-10', today)).toMatchObject({ key: '2026-02' });
    expect(resolvePeriod('year', '2026', today)).toMatchObject({ key: '2026', from: '2026-01-01', to: '2026-12-31' });
    expect(resolvePeriod('year', '2026-06-15', today)).toMatchObject({ key: '2026' });
  });
  it('rejects non-dates with 400', () => {
    for (const [r, d] of [['day', '2026-02-30'], ['day', '2026-02'], ['day', '2026'], ['month', '2026'], ['month', '2026-13'], ['year', '1999'], ['year', '2101']] as const) {
      expect(() => resolvePeriod(r, d, today)).toThrow(/Ngày không hợp lệ/);
    }
  });
});
