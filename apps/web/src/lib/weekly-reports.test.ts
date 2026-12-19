import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fixture from './__fixtures__/2026-W51.json';
import { isSafeImageSrc, isValidWeek, listWeeks, loadWeeklyReport, validateReport } from './weekly-reports';

const clone = () => JSON.parse(JSON.stringify(fixture)) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const dirWith = (files: Record<string, unknown>) => {
  const d = mkdtempSync(path.join(tmpdir(), 'wr-'));
  for (const [n, v] of Object.entries(files)) writeFileSync(path.join(d, n), typeof v === 'string' ? v : JSON.stringify(v));
  return d;
};

describe('week regex', () => {
  it.each(['2026-W01', '2026-W09', '2026-W10', '2026-W49', '2026-W51', '2026-W53'])('accepts %s', (w) => expect(isValidWeek(w)).toBe(true));
  it.each(['2026-w51', '2026-W5', '2026-W54', '2026-W00', '2026-W60', 'foo', '', '2026-W51/', ' 2026-W51', '2026-W51\n', '../2026-W51'])('rejects %j', (w) => expect(isValidWeek(w)).toBe(false));
});

describe('validateReport', () => {
  it('accepts the fixture', () => expect(validateReport(clone(), '2026-W51').week).toBe('2026-W51'));
  it('rejects a week that differs from the file name', () => expect(() => validateReport(clone(), '2026-W50')).toThrow(/must equal the file name/));
  it('rejects a missing title', () => { const r = clone(); delete r['title']; expect(() => validateReport(r, '2026-W51')).toThrow(/"title"/); });
  it('rejects an unknown block type', () => { const r = clone(); r['sections'][0].blocks.push({ type: 'html', text: '<b>' }); expect(() => validateReport(r, '2026-W51')).toThrow(/unknown block type/); });
  it('rejects a figure outside the week image folder', () => {
    for (const src of ['https://evil.test/a.png', '/weekly-reports/2026-W50/a.png', '/weekly-reports/2026-W51/../x.png', '/weekly-reports/2026-W51/a.png?x=1']) {
      const r = clone(); r['sections'][0].blocks[4].src = src; expect(() => validateReport(r, '2026-W51')).toThrow(/figure src/);
    }
  });
  it('rejects a bad date and duplicate section ids', () => {
    const a = clone(); a['publishedAt'] = '2026-12-19'; expect(() => validateReport(a, '2026-W51')).toThrow(/dd\/MM\/yyyy/);
    const b = clone(); b['sections'].push(b['sections'][0]); expect(() => validateReport(b, '2026-W51')).toThrow(/unique/);
  });
  it('isSafeImageSrc', () => expect(isSafeImageSrc('/weekly-reports/2026-W51/a.png', '2026-W51')).toBe(true));
});

const pub = (withImage: boolean) => {
  const d = mkdtempSync(path.join(tmpdir(), 'wr-pub-'));
  if (withImage) { mkdirSync(path.join(d, 'weekly-reports', '2026-W51'), { recursive: true }); writeFileSync(path.join(d, 'weekly-reports', '2026-W51', 'a.png'), 'x'); }
  return d;
};

describe('load / list', () => {
  it('lists and loads weeks from a directory, null for unknown or malformed', () => {
    const d = dirWith({ '2026-W51.json': fixture, 'README.md': 'x' });
    const p = pub(true);
    expect(listWeeks(d, p)).toEqual(['2026-W51']);
    expect(loadWeeklyReport('2026-W51', d, p)?.title).toContain('2026');
    expect(loadWeeklyReport('2026-W50', d, p)).toBeNull();
    expect(loadWeeklyReport('2026-w51', d, p)).toBeNull();
  });
  it('fails clearly on invalid JSON, bad file names and invalid content', () => {
    expect(() => listWeeks(dirWith({ '2026-W51.json': '{nope' }))).toThrow(/not valid JSON/);
    expect(() => listWeeks(dirWith({ 'foo.json': fixture }))).toThrow(/file name/);
    expect(() => listWeeks(dirWith({ '2026-W50.json': fixture }))).toThrow(/must equal the file name/);
  });
  it('fails the build when a figure file is missing under public', () => {
    const d = dirWith({ '2026-W51.json': fixture });
    expect(() => listWeeks(d, pub(false))).toThrow(/figure file missing: public\/weekly-reports\/2026-W51\/a\.png/);
    expect(() => loadWeeklyReport('2026-W51', d, pub(false))).toThrow(/figure file missing/);
  });
  it('returns [] when the content directory is missing', () => expect(listWeeks('/nonexistent-dir-xyz')).toEqual([]));
});
