import { describe, expect, it } from 'vitest';
import { addVnDays, formatRange, presetLabel, resolvePreset, toApiRange, vnDateOf, vnDayStart, formatVnInstant } from './date';

describe('Vietnam-day boundaries', () => {
  it('vnDateOf: 16:59:59.999Z is still the same VN day, 17:00Z is the next', () => {
    expect(vnDateOf(new Date('2025-01-19T16:59:59.999Z'))).toBe('2025-01-19');
    expect(vnDateOf(new Date('2025-01-19T17:00:00.000Z'))).toBe('2025-01-20');
  });
  it('00:00–07:00 VN window belongs to the VN day, not the UTC day', () => {
    expect(vnDateOf(new Date('2025-01-19T17:00:00Z'))).toBe('2025-01-20'); // 00:00 VN
    expect(vnDateOf(new Date('2025-01-19T23:59:00Z'))).toBe('2025-01-20'); // 06:59 VN
    expect(vnDateOf(new Date('2025-01-20T00:00:00Z'))).toBe('2025-01-20'); // 07:00 VN
    expect(formatVnInstant(new Date('2025-01-19T18:00:00Z'))).toBe('20/01/2025');
  });
  it('demo now 20/01/2025 12:45 VN = 05:45Z', () => {
    expect(vnDateOf(new Date('2025-01-20T05:45:00Z'))).toBe('2025-01-20');
  });
  it('vnDayStart is VN midnight in UTC', () => {
    expect(vnDayStart('2025-01-20').toISOString()).toBe('2025-01-19T17:00:00.000Z');
    expect(() => vnDayStart('2025-02-30')).toThrow();
  });
  it('addVnDays crosses months/years', () => {
    expect(addVnDays('2025-01-01', -1)).toBe('2024-12-31');
    expect(addVnDays('2024-02-28', 2)).toBe('2024-03-01');
  });
});

describe('inclusive UI range → exclusive API range', () => {
  it('end day is inclusive: to is the next VN midnight', () => {
    expect(toApiRange({ from: '2025-01-14', to: '2025-01-20' })).toEqual({ from: '2025-01-13T17:00:00.000Z', to: '2025-01-20T17:00:00.000Z' });
  });
  it('same-day range covers exactly that VN day', () => {
    const r = toApiRange({ from: '2025-01-20', to: '2025-01-20' });
    expect(r).toEqual({ from: '2025-01-19T17:00:00.000Z', to: '2025-01-20T17:00:00.000Z' });
    expect(Date.parse(r.to) - Date.parse(r.from)).toBe(86_400_000);
  });
  it('rejects an inverted range', () => { expect(() => toApiRange({ from: '2025-01-21', to: '2025-01-20' })).toThrow(); });
});

describe('presets resolved against org now', () => {
  const now = new Date('2025-01-20T05:45:00Z');
  it('7 ngày qua on 20/01/2025 = 14/01–20/01/2025', () => {
    expect(resolvePreset('7d', now)).toEqual({ from: '2025-01-14', to: '2025-01-20' });
    expect(presetLabel('7d', now)).toBe('7 ngày qua (14/01/2025 – 20/01/2025)');
    expect(formatRange(resolvePreset('7d', now))).toBe('(14/01/2025 – 20/01/2025)');
  });
  it('uses the VN day at 00:00–07:00 VN (UTC day is still yesterday)', () => {
    expect(resolvePreset('7d', new Date('2025-01-19T18:00:00Z')).to).toBe('2025-01-20');
  });
  it('30/90 days', () => {
    expect(resolvePreset('30d', now)).toEqual({ from: '2024-12-22', to: '2025-01-20' });
    expect(resolvePreset('90d', now).from).toBe('2024-10-23');
  });
});
