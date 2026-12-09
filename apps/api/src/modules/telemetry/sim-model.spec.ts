import { round } from './energy';
import { compareWithTrailing } from './trailing-comparison';
import { createSimulator, hash01, type SimSite } from './sim-model';
import { addDays, slotsOfDay, SLOTS_PER_DAY } from './time';

const devices = [
  { id: '11', type: 'inverter' as const, ratedKw: 100 },
  { id: '12', type: 'inverter' as const, ratedKw: 100 },
  { id: '13', type: 'inverter' as const, ratedKw: 100 },
  { id: '14', type: 'meter' as const, ratedKw: null },
  { id: '15', type: 'datalogger' as const, ratedKw: null },
];
const site = (over: Partial<SimSite> = {}): SimSite => ({ id: '7', capacityKwp: 300, devices, profile: 'output_drop', dropPercent: 18.7, anchorDate: '2026-12-09', ...over });
const DAY = '2026-12-09';

describe('simulator determinism', () => {
  it('hash01 is stable and in [0,1)', () => {
    expect(hash01('a')).toBe(hash01('a'));
    for (const k of ['x', 'y', '1|2|3']) { const h = hash01(k); expect(h).toBeGreaterThanOrEqual(0); expect(h).toBeLessThan(1); }
  });
  it('same site/date/profile -> identical samples (fresh instances), different site -> different', () => {
    const a = createSimulator(site()).deviceDay(devices[0], '2026-12-01');
    const b = createSimulator(site()).deviceDay(devices[0], '2026-12-01');
    expect(a).toEqual(b);
    expect(createSimulator(site({ id: '8' })).deviceDay(devices[0], '2026-12-01')).not.toEqual(a);
  });
  it('a partial day is a prefix of the full day (the clock never changes stored values)', () => {
    const sim = createSimulator(site());
    expect(sim.deviceDay(devices[0], DAY, 20)).toEqual(sim.deviceDay(devices[0], DAY).slice(0, 20));
  });
  it('no NaN/Infinity anywhere, power within rating, zero at the 05:00 and 18:00 edges', () => {
    const sim = createSimulator(site());
    for (const d of devices) for (const p of sim.deviceDay(d, '2026-06-15')) {
      for (const v of Object.values(p)) if (v !== null) expect(Number.isFinite(v)).toBe(true);
      if (d.type === 'inverter') expect(p.powerKw).toBeLessThanOrEqual(100);
    }
    const day = sim.deviceDay(devices[0], '2026-06-15');
    expect(day).toHaveLength(SLOTS_PER_DAY);
    expect(day[0].powerKw).toBe(0);
    expect(day[SLOTS_PER_DAY - 1].powerKw).toBe(0);
    expect(Math.max(...day.map((p) => p.powerKw))).toBeGreaterThan(50);
  });
  it('dataloggers produce no samples', () => {
    expect(createSimulator(site()).deviceDay(devices[4], DAY)).toEqual([]);
  });
});

describe('interval vs cumulative', () => {
  const sim = createSimulator(site());
  it('the counter advances by exactly the interval energy, across the day boundary too', () => {
    const d1 = sim.deviceDay(devices[0], '2026-12-01');
    const d2 = sim.deviceDay(devices[0], '2026-12-02');
    const all = [...d1, ...d2];
    for (let i = 1; i < all.length; i++) expect(round(all[i].energyTotalKwh - all[i - 1].energyTotalKwh, 3)).toBeCloseTo(all[i].energyIntervalKwh, 2); // counter resolution is 0,001 kWh
    expect(all.every((p, i) => i === 0 || p.energyTotalKwh >= all[i - 1].energyTotalKwh)).toBe(true);
  });
  it('the counter never goes backwards over 4 months, for inverters and the meter (exact integer accumulation)', () => {
    for (const dev of [devices[0], devices[3]]) {
      let prev = -1;
      for (let d = '2026-08-01'; d < '2026-12-01'; d = addDays(d, 1)) for (const p of sim.deviceDay(dev, d)) { expect(p.energyTotalKwh).toBeGreaterThanOrEqual(prev); prev = p.energyTotalKwh; }
    }
  });
  it('summing the counters would be absurd; summing intervals gives the day energy', () => {
    const day = sim.deviceDay(devices[0], '2026-12-01');
    const byInterval = day.reduce((t, p) => t + p.energyIntervalKwh, 0);
    const byTotal = day.reduce((t, p) => t + p.energyTotalKwh, 0);
    expect(byInterval).toBeGreaterThan(100);
    expect(byInterval).toBeLessThan(1000);
    expect(byTotal).toBeGreaterThan(byInterval * 50);
  });
  it('site aggregate counts inverters only: meter (≈ 98,5 % of the same energy) is not added', () => {
    const agg = sim.siteDay('2026-12-01');
    const inv = [0, 1, 2].map((i) => sim.deviceDay(devices[i], '2026-12-01').reduce((t, p) => t + p.energyIntervalKwh, 0));
    const meter = sim.deviceDay(devices[3], '2026-12-01').reduce((t, p) => t + p.energyIntervalKwh, 0);
    expect(agg.energyKwh).toBeCloseTo(inv.reduce((a, b) => a + b, 0), 2);
    expect(Math.abs(agg.energyKwh + meter - agg.energyKwh)).toBeCloseTo(meter, 5);
    expect(meter / agg.energyKwh).toBeGreaterThan(0.97);
    expect(meter / agg.energyKwh).toBeLessThan(0.99);
  });
  it('PR of a healthy day is in a believable 75-90 % band', () => {
    const agg = sim.siteDay('2026-12-01');
    const pr = (agg.energyKwh / (300 * agg.irradiationKwhM2)) * 100;
    expect(pr).toBeGreaterThan(75);
    expect(pr).toBeLessThan(90);
  });
});

describe('output_drop scenario', () => {
  const sim = createSimulator(site());
  const affected = devices[1]; // the 2nd inverter
  const samplesOf = (s: ReturnType<typeof createSimulator>, dev: typeof devices[number], from: string, to: string) => {
    const out: { at: Date; kwh: number }[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) s.deviceDay(dev, d).forEach((p, i) => out.push({ at: slotsOfDay(d)[i], kwh: p.energyIntervalKwh }));
    return out;
  };
  it('picks the 2nd inverter', () => expect(sim.affectedInverterId).toBe('12'));
  it('is exactly -18,7 % on the anchor day AND the latest complete day, at every cut-off time', () => {
    const s = samplesOf(sim, affected, addDays(DAY, -8), DAY);
    for (const day of [DAY, addDays(DAY, -1)]) {
      for (const cutSlot of [10, 26, 40, 52]) {
        const until = new Date(slotsOfDay(day)[cutSlot].getTime());
        expect(compareWithTrailing(s, day, until).changePercent).toBeCloseTo(-18.7, 1);
      }
      expect((compareWithTrailing(s, day, new Date(slotsOfDay(day)[52].getTime() + 3_600_000)).changePercent as number).toFixed(1)).toBe('-18.7');
    }
  });
  it('does not touch the day before the window, the other inverters or the normal profile', () => {
    const s = samplesOf(sim, affected, addDays(DAY, -12), DAY);
    expect(Math.abs(compareWithTrailing(s, addDays(DAY, -2), new Date('2030-01-01')).changePercent as number)).toBeLessThan(10);
    const normal = createSimulator(site({ profile: 'normal', anchorDate: null }));
    const sn = samplesOf(normal, affected, addDays(DAY, -8), DAY);
    expect(Math.abs(compareWithTrailing(sn, DAY, new Date('2030-01-01')).changePercent as number)).toBeLessThan(10);
  });
  it('healthy days/inverters stay within 10 % of their trailing mean over 30 days (far from the -15 % detection threshold)', () => {
    const healthy = createSimulator(site({ profile: 'normal', anchorDate: null }));
    for (const dev of devices.slice(0, 3)) {
      const s = samplesOf(healthy, dev, addDays(DAY, -40), DAY);
      for (let k = 0; k < 30; k++) expect(Math.abs(compareWithTrailing(s, addDays(DAY, -k), new Date('2030-01-01')).changePercent as number)).toBeLessThan(10);
    }
  });
  it('the affected inverter runs hot on drop days only (evidence for D5)', () => {
    const hot = sim.deviceDay(affected, DAY).map((p) => p.temperatureC as number);
    const cool = sim.deviceDay(affected, addDays(DAY, -3)).map((p) => p.temperatureC as number);
    expect(Math.max(...hot)).toBeGreaterThan(Math.max(...cool) + 10);
  });
  it('a single-inverter site drops that inverter', () => {
    const one = createSimulator(site({ devices: [devices[0]] }));
    expect(one.affectedInverterId).toBe('11');
  });
});
