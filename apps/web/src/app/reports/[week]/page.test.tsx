import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import fixture from '@/lib/__fixtures__/2026-W51.json';

const notFound = vi.hoisted(() => vi.fn(() => { throw new Error('NEXT_NOT_FOUND'); }));
vi.mock('next/navigation', () => ({ notFound }));
vi.mock('@/lib/weekly-reports', async (orig) => {
  const m = await orig<typeof import('@/lib/weekly-reports')>();
  return { ...m, listWeeks: () => ['2026-W51'], loadWeeklyReport: (w: string) => (w === '2026-W51' ? m.validateReport(fixture, w) : m.loadWeeklyReport(w, '/nonexistent-dir-xyz')) };
});
import Page, { dynamicParams, generateMetadata, generateStaticParams } from './page';

const render = async (week: string) => renderToStaticMarkup(await Page({ params: Promise.resolve({ week }) }));

describe('weekly report page', () => {
  beforeEach(() => { notFound.mockClear(); });
  it('is static-only: known weeks pre-rendered, dynamicParams off', () => {
    expect(dynamicParams).toBe(false);
    expect(generateStaticParams()).toEqual([{ week: '2026-W51' }]);
  });
  it('renders the summary card before the sections, with week label and coverage', async () => {
    const html = await render('2026-W51');
    expect(html.indexOf('Tóm tắt nhanh')).toBeGreaterThan(-1);
    expect(html.indexOf('Tóm tắt nhanh')).toBeLessThan(html.indexOf('Tổng quan'));
    expect(html).toContain('Tuần 51 · 14/12 – 20/12/2026');
    expect(html).toContain('Dữ liệu mẫu để kiểm thử');
    expect(html).toContain('<img src="/weekly-reports/2026-W51/a.png"');
    expect(html).toContain('width="800"');
  });
  it('escapes content as text (no HTML injection)', async () => {
    const html = await render('2026-W51');
    expect(html).toContain('&lt;b&gt;không phải HTML&lt;/b&gt;');
    expect(html).not.toContain('<b>không');
  });
  it('404s unknown and malformed weeks', async () => {
    for (const w of ['2026-W50', '2026-w51', '2026-W5', '2026-W54', 'foo']) await expect(render(w)).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFound).toHaveBeenCalledTimes(5);
  });
  it('is noindex', async () => {
    expect((await generateMetadata({ params: Promise.resolve({ week: '2026-W51' }) })).robots).toEqual({ index: false, follow: false });
  });
});
