import { describe, expect, it } from 'vitest';
import { SITE_LIFECYCLE_STAGES } from '@dt/shared';
import { deriveLifecycleSteps } from './lifecycleLogic';

const states = (r: ReturnType<typeof deriveLifecycleSteps>) => r.steps.map((s) => s.state);

describe('deriveLifecycleSteps', () => {
  it('has the six stages in order', () => {
    expect(deriveLifecycleSteps({ lifecycleStage: 'tu_van' }).steps.map((s) => s.label)).toEqual(['Tư vấn', 'Khảo sát', 'Báo giá', 'Lắp đặt', 'Vận hành', 'Bảo trì']);
  });
  it.each(SITE_LIFECYCLE_STAGES.map((s, i) => [s, i] as const))('%s: before = done, itself = current, after = todo', (stage, i) => {
    const st = states(deriveLifecycleSteps({ lifecycleStage: stage }));
    expect(st.filter((x) => x === 'done')).toHaveLength(i);
    expect(st[i]).toBe('current');
    expect(st.filter((x) => x === 'todo')).toHaveLength(5 - i);
  });
  it('dates: vận hành = commissioning, bảo trì = first ticket, others none', () => {
    const r = deriveLifecycleSteps({ lifecycleStage: 'bao_tri', commissioningDate: '2024-03-05' }, '2025-01-09T06:00:00.000Z');
    expect(r.steps.map((s) => s.at)).toEqual([null, null, null, null, '05/03/2024', '09/01/2025']);
    expect(deriveLifecycleSteps({ lifecycleStage: 'van_hanh' }).steps[4].at).toBeNull();
  });
  it('draft: nothing marked, "Bản nháp" note', () => {
    const r = deriveLifecycleSteps({ lifecycleStage: 'van_hanh', isDraft: true, commissioningDate: '2024-03-05' });
    expect(states(r).every((x) => x === 'todo')).toBe(true);
    expect(r.note).toMatch(/Bản nháp/);
  });
  it('missing stage: all todo + "chưa có dữ liệu" note', () => {
    const r = deriveLifecycleSteps({});
    expect(states(r).every((x) => x === 'todo')).toBe(true);
    expect(r.note).toMatch(/hưa có dữ liệu/);
  });
  it('uses real stageDates; estimated gets "~", unknown stays "—" (falls back only to known facts)', () => {
    const stageDates = { tu_van: null, khao_sat: { enteredAt: '2024-01-10T00:00:00.000Z', estimated: false }, bao_gia: null, lap_dat: null, van_hanh: { enteredAt: '2024-03-05T00:00:00.000Z', estimated: true }, bao_tri: null } as never;
    const { steps } = deriveLifecycleSteps({ lifecycleStage: 'van_hanh', stageDates });
    expect(steps.map((s) => s.at)).toEqual([null, '10/01/2024', null, null, '~05/03/2024', null]);
  });
  it('never shows dates on stages after the current one', () => {
    const stageDates = { tu_van: null, khao_sat: null, bao_gia: null, lap_dat: null, van_hanh: { enteredAt: '2024-03-05T00:00:00.000Z', estimated: false }, bao_tri: { enteredAt: '2025-01-01T00:00:00.000Z', estimated: false } } as never;
    const { steps } = deriveLifecycleSteps({ lifecycleStage: 'van_hanh', stageDates }, '2025-01-05T00:00:00.000Z');
    expect(steps[5].at).toBeNull();
    expect(steps[4].at).toBe('05/03/2024');
  });
});
