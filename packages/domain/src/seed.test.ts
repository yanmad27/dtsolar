import { describe, expect, it } from 'vitest';
import { buildSeed } from './seed';

describe('seed', () => {
  const s = buildSeed();
  it('is deterministic', () => {
    expect(buildSeed()).toEqual(s);
  });
  it('contains the demo plant and alert', () => {
    const la1 = s.plants.find((p) => p.slug === 'long-an-1');
    expect(la1?.name).toBe('NM ĐMT Long An 1');
    expect(la1?.adapter).toContain('Huawei');
    expect(s.alerts.some((a) => a.id === 'alert-la1-output-drop' && a.plantId === la1?.id)).toBe(true);
  });
  it('has 7 days of production per plant', () => {
    expect(s.customers.length).toBe(8);
    expect(s.plants.length).toBe(10);
    expect(s.production.length).toBe(70);
  });
});
