// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { AlertAnalysisDto, AlertDto } from '@dt/shared';

const NAME = '<img src=x onerror=alert(1)>Nhà máy <b>A</b>';
const alert = { id: '7', siteId: '3', siteName: NAME, siteSlug: 'a', deviceCode: 'INV-02', type: 'output_drop', severity: 'cao', status: 'mo', title: `Giảm ${NAME}`, description: `Mô tả ${NAME}`, detectedAt: '2026-03-09T01:00:00Z', changePercent: -18.7, seenAt: null, latestAnalysisId: '9' } as unknown as AlertDto;
const analysis = {
  id: '9', alertId: '7', version: 1, cause: `Do ${NAME}`, confidence: 0.86, explanation: `Giải thích ${NAME}`, recommendations: [{ step: 1, text: `Kiểm tra ${NAME}` }],
  analyzerVersion: 'rules-v1', window: { date: '2026-03-09', start: '2026-03-08T17:00:00Z', end: '2026-03-09T05:00:00Z', timezone: 'UTC+7' }, coverage: { currentPct: 98, baselineDays: 7 },
  evidence: [{ key: 'inverter_energy', metric: 'Sản lượng', baseline: 10, current: 8, unit: 'kWh', changePercent: -20, window: { date: '2026-03-09', start: '2026-03-08T17:00:00Z', end: '2026-03-09T05:00:00Z', timezone: 'UTC+7' }, coveragePct: 97 }],
  createdAt: '2026-03-09T02:00:00Z', simulated: true,
} as unknown as AlertAnalysisDto;

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }), useSearchParams: () => new URLSearchParams('alert=7') }));
let historyPending = false;
const q = <T,>(data: T) => ({ data, isPending: false, isError: false, refetch: vi.fn() });
const mut = () => ({ mutate: vi.fn(), isPending: false });
vi.mock('@/lib/api/hooks', () => ({
  useSites: () => q({ items: [] }),
  useAlerts: () => q({ items: [alert], total: 1 }),
  useAlert: () => q(undefined),
  useAlertAnalyses: () => (historyPending ? { data: undefined, isPending: true, isError: false, isSuccess: false, refetch: vi.fn() } : { ...q({ items: [analysis], total: 1 }), isSuccess: true }),
  useRunAlertAnalysis: mut, useDetectSite: mut, useMarkAlertSeen: mut,
}));
vi.mock('@/core', async (orig) => ({ ...(await orig<typeof import('@/core')>()), useToast: () => ({ toast: vi.fn() }), Can: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

afterEach(() => { cleanup(); historyPending = false; });
describe('alerts-analysis page', () => {
  it('renders user-controlled text literally (escaped), never as HTML', async () => {
    const { default: Page } = await import('./page');
    const { container } = render(<Page />);
    expect(container.querySelector('img')).toBeNull();
    expect([...container.querySelectorAll('b')].some((b) => b.textContent === 'A')).toBe(false);
    expect(screen.getAllByText((t) => t.includes('<img src=x onerror=alert(1)>Nhà máy <b>A</b>')).length).toBeGreaterThan(3);
  });
  it('keeps the ticket button disabled and carries the analysis id', async () => {
    const { default: Page } = await import('./page');
    const { container } = render(<Page />);
    expect((screen.getByRole('button', { name: 'Tạo phiếu bảo trì' }) as HTMLButtonElement).disabled).toBe(true);
    expect(container.querySelector('[data-href="/maintenance?alertId=7&analysisId=9"]')).not.toBeNull();
  });
  it('keeps "Phân tích" disabled until the history has loaded', async () => {
    historyPending = true;
    const { default: Page } = await import('./page');
    render(<Page />);
    expect((screen.getByRole('button', { name: 'Phân tích' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
