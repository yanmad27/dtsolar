import { describe, expect, it } from 'vitest';
import type { AlertAnalysisDto, DetectResult } from '@dt/shared';
import { HttpError } from '@/lib/api/client';
import {
  analysisFailure, detectNotice, formatChange, formatConfidence, formatCoverage, formatDateTime, formatWindow, initialFilters, isUnchangedRun, maintenanceHref, pickSelected, rangeParams, vnRangeToInstants,
} from './alertsLogic';

describe('formatters', () => {
  it('formats instants as dd/MM/yyyy HH:mm in UTC+7', () => {
    expect(formatDateTime('2026-03-09T20:30:00.000Z')).toBe('10/03/2026 03:30');
    expect(formatDateTime(null)).toBe('–');
    expect(formatDateTime('nope')).toBe('–');
  });
  it('formats the window with timezone', () => {
    expect(formatWindow({ date: '2026-03-09', start: '2026-03-08T17:00:00Z', end: '2026-03-09T05:00:00Z', timezone: 'UTC+7' })).toBe('09/03/2026 00:00 – 09/03/2026 12:00 UTC+7');
  });
  it('formats confidence, coverage and change in vi-VN', () => {
    expect(formatConfidence(0.865)).toMatch(/^8[67]%$/);
    expect(formatConfidence(0.86)).toBe('86%');
    expect(formatCoverage(98.5)).toBe('98,5%');
    expect(formatChange(-18.7)).toBe('-18,7%');
    expect(formatChange(2)).toBe('+2,0%');
    expect(formatChange(null)).toBe('–');
  });
  it('links to the ticket on the maintenance board', () => {
    expect(maintenanceHref('34')).toBe('/maintenance?ticket=34');
  });
});

describe('analysis / detect handling', () => {
  it('detects an unchanged re-run by analysis id', () => {
    const v = (id: string) => ({ id }) as AlertAnalysisDto;
    expect(isUnchangedRun(v('5'), [v('5'), v('4')])).toBe(true);
    expect(isUnchangedRun(v('6'), [v('5')])).toBe(false);
  });
  it('409 offers re-detection with the server message; other errors do not', () => {
    expect(analysisFailure(new HttpError(409, 'Dữ liệu đã thay đổi, hãy chạy phát hiện lại.'))).toEqual({ conflict: true, message: 'Dữ liệu đã thay đổi, hãy chạy phát hiện lại.' });
    expect(analysisFailure(new HttpError(500, 'boom')).conflict).toBe(false);
    expect(analysisFailure(new HttpError(403, 'x')).message).toContain('quyền');
  });
  it('cooldown gives an info notice, otherwise counts', () => {
    const base = { created: [{}], updated: [], unchanged: [{}, {}], skipped: [] } as unknown as DetectResult;
    expect(detectNotice({ ...base, cooldown: true }).tone).toBe('info');
    const ok = detectNotice(base);
    expect(ok.tone).toBe('success');
    expect(ok.description).toBe('Tạo mới 1 · cập nhật 0 · không đổi 2');
  });
});

describe('vnRangeToInstants', () => {
  it('same-day range spans the whole Vietnam day (to exclusive)', () => {
    expect(vnRangeToInstants('2026-03-09', '2026-03-09')).toEqual({ from: '2026-03-08T17:00:00.000Z', to: '2026-03-09T17:00:00.000Z' });
  });
  it('crosses month boundaries', () => {
    expect(vnRangeToInstants('2026-01-31', '2026-01-31').to).toBe('2026-01-31T17:00:00.000Z');
    expect(vnRangeToInstants('2026-02-28', '2026-02-28').to).toBe('2026-02-28T17:00:00.000Z');
    expect(vnRangeToInstants('2026-02-27', '2026-03-01')).toEqual({ from: '2026-02-26T17:00:00.000Z', to: '2026-03-01T17:00:00.000Z' });
  });
  it('includes the 00:00-07:00 VN window (previous UTC day)', () => {
    const { from } = vnRangeToInstants('2026-03-09', '');
    expect(Date.parse('2026-03-08T18:30:00Z')).toBeGreaterThanOrEqual(Date.parse(from!)); // 01:30 VN on 09/03
  });
  it('ignores empty or invalid days', () => {
    expect(vnRangeToInstants('', 'x')).toEqual({ from: undefined, to: undefined });
  });
});

describe('selection and filters', () => {
  const rows = [{ id: '1' }, { id: '2' }];
  it('auto-selects the first row, honours ?alert=, and does not guess for an id outside the page', () => {
    expect(pickSelected('', rows)).toEqual({ id: '1' });
    expect(pickSelected('2', rows)).toEqual({ id: '2' });
    expect(pickSelected('9', rows)).toBeUndefined();
    expect(pickSelected('', [])).toBeUndefined();
  });
  const NOW = new Date('2025-01-20T05:45:00Z'); // 20/01/2025 12:45 UTC+7
  it('defaults to the 7 VN days ending today and sends them as from (inclusive) / to (exclusive)', () => {
    const f = initialFilters(NOW);
    expect(f.range).toMatchObject({ preset: '7d', from: '2025-01-14', to: '2025-01-20' });
    expect(rangeParams(f.range)).toEqual({ from: '2025-01-13T17:00:00.000Z', to: '2025-01-20T17:00:00.000Z' });
  });
  it('reset returns every filter to its default, including the range and page', () => {
    const dirty = { ...initialFilters(NOW), siteId: '3', type: 'output_drop', severity: 'cao', page: 3, range: { preset: 'custom' as const, from: '2025-01-01', to: '2025-01-02' } };
    expect(dirty).not.toEqual(initialFilters(NOW));
    expect(initialFilters(NOW)).toEqual({ siteId: '', type: '', severity: '', range: { preset: '7d', from: '2025-01-14', to: '2025-01-20' }, page: 1 });
  });
});
