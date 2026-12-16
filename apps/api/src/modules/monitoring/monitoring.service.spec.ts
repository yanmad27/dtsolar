import { prDeltaPoints } from './monitoring.service';

describe('prDeltaPoints: the delta is computed from the displayed 1-decimal values', () => {
  it('78,44 vs 77,06 shows 78,4 and 77,1: delta is 1,3 (unrounded 1,38 would give 1,4)', () => {
    expect(prDeltaPoints(78.44, 77.06)).toBe(1.3);
  });
  it.each([[78.449, 77.051], [78.36, 77.14], [60.05, 59.949], [90.04, 85.96], [12.345, 78.987]])('delta === round1(round1(%s) - round1(%s))', (a, b) => {
    const r1 = (v: number) => Math.round(v * 10) / 10;
    expect(prDeltaPoints(a, b)).toBeCloseTo(r1(r1(a) - r1(b)), 10);
  });
  it('null when either side is missing', () => {
    expect(prDeltaPoints(null, 77.1)).toBeNull();
    expect(prDeltaPoints(78.4, null)).toBeNull();
  });
});
