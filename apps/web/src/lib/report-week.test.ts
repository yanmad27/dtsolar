import { describe, expect, it } from 'vitest';
import { REPORT_404_PATH, WEEK_RE, reportsNotFoundTarget } from './report-week';

describe('reportsNotFoundTarget', () => {
  it.each(['/reports/2026-W51', '/reports/2026-W01', '/reports/2026-W53'])('lets %s through', (p) => expect(reportsNotFoundTarget(p)).toBeNull());
  it.each(['/reports/2026-w51', '/reports/2026-W5', '/reports/2026-W54', '/reports/2026-W00', '/reports/foo', '/reports/2026-W51/', '/reports/2026-W50/', '/reports/%E0%A4%A', '/reports/2026-W51%0A'])('404s %s', (p) => expect(reportsNotFoundTarget(p)).toBe(REPORT_404_PATH));
  it.each(['/reports', '/reports/', '/reports/2026-W51/x', '/report/foo', '/reportsx/foo', '/dashboard', '/', REPORT_404_PATH])('ignores %s', (p) => expect(reportsNotFoundTarget(p)).toBeNull());
  it('WEEK_RE is case-sensitive', () => expect(WEEK_RE.test('2026-w51')).toBe(false));
});
