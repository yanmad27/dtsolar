// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Suspense } from 'react';

let search = '';
const replace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace }), usePathname: () => '/sites/1/monitoring', useSearchParams: () => new URLSearchParams(search) }));
const daySummary = vi.fn();
const dev = (id: string, vendor: string) => ({ id, code: `INV-0${id}`, label: `INV-0${id} (String ${id})`, serial: id, model: null, vendor, health: 'healthy', voltageV: 1, currentA: 1, temperatureC: 1, powerKw: 1, sampleAt: null });
vi.mock('@/lib/api/hooks', () => ({
  useIsDemoOrg: () => true,
  useOrgNow: () => ({ now: new Date('2025-01-20T05:45:00Z'), ready: true, error: false, refetch: vi.fn() }),
  useSiteDaySummary: (...a: unknown[]) => daySummary(...a),
  useSiteDetail: () => ({ data: undefined }),
  useSiteDevices: () => ({ data: { items: [dev('1', 'huawei_fusionsolar'), dev('2', 'growatt')], total: 2 }, isPending: false, error: null, refetch: vi.fn() }),
  useSiteEvents: () => ({ data: undefined, isPending: true }),
  useSiteMonitoring: () => ({ isPending: true }),
}));
vi.mock('@/components/monitoring/DayView', async (orig) => ({ ...(await orig<object>()), DayCurveCard: () => null, DayKpis: () => null, EventsCard: () => null, WeatherCard: () => null }));
vi.mock('@/components/monitoring/SiteHeaderCard', () => ({ SiteHeaderCard: () => null }));
const viewed = vi.fn();
vi.mock('@/lib/api/onboarding-hooks', () => ({ useReportMonitoringViewed: () => viewed() }));
afterEach(() => { cleanup(); search = ''; replace.mockReset(); daySummary.mockReset(); viewed.mockReset(); });
const params = Promise.resolve({ siteId: '1' });
Object.assign(params, { status: 'fulfilled', value: { siteId: '1' } }); // React `use()` reads a settled promise synchronously

describe('site monitoring page', () => {
  it('keeps the mode and date controls when the summary fails (bad date in the URL)', async () => {
    search = 'range=month&date=2025-99-99';
    daySummary.mockReturnValue({ isPending: false, error: new Error('x'), data: undefined, refetch: vi.fn() });
    const { default: Page } = await import('./page');
    render(<Suspense fallback={null}><Page params={params} /></Suspense>);
    expect(await screen.findByText('Không tải được dữ liệu giám sát.')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Tháng' })).toBeTruthy();
    expect(screen.getByLabelText('Tháng trước')).toBeTruthy();
    expect(daySummary).toHaveBeenCalledWith('1', ''); // invalid date → default (and the day query is off for month)
  });
  it('error fallback date control defaults to the org-clock day (demo_now 20/01/2025), not the device date', async () => {
    search = 'range=month';
    daySummary.mockReturnValue({ isPending: false, error: new Error('x'), data: undefined, refetch: vi.fn() });
    const { default: Page } = await import('./page');
    render(<Suspense fallback={null}><Page params={params} /></Suspense>);
    expect(await screen.findByText('Không tải được dữ liệu giám sát.')).toBeTruthy();
    expect(screen.getByText('Tháng 01/2025')).toBeTruthy();
  });
  it('reports the onboarding monitoring_viewed event from the page', async () => {
    daySummary.mockReturnValue({ isPending: true, error: null, data: undefined, refetch: vi.fn() });
    const { default: Page } = await import('./page');
    render(<Suspense fallback={null}><Page params={params} /></Suspense>);
    await waitFor(() => expect(viewed).toHaveBeenCalled());
  });
  it('devices page uses the vendor-aware columns ("Hãng" when multi-vendor)', async () => {
    const { default: Devices } = await import('./devices/page');
    render(<Suspense fallback={null}><Devices params={params} /></Suspense>);
    expect(await screen.findByText('Hãng')).toBeTruthy();
    expect(screen.getByText('Growatt')).toBeTruthy();
  });
  const summary = (source?: object) => ({ isPending: false, error: null, refetch: vi.fn(), data: { source, simulated: !source, date: '2025-01-20', today: '2025-01-20', capacityKwp: { value: 50 }, site: { id: '1', name: 'S' } } });
  it('labels a simulated site "mô phỏng" and not as real data', async () => {
    daySummary.mockReturnValue(summary());
    const { default: Page } = await import('./page');
    render(<Suspense fallback={null}><Page params={params} /></Suspense>);
    expect(await screen.findByText('Dữ liệu mô phỏng')).toBeTruthy();
    expect(screen.queryByText(/Dữ liệu thật/)).toBeNull();
  });
  it('does not label a vendor site "mô phỏng"', async () => {
    daySummary.mockReturnValue(summary({ kind: 'vendor', stale: false, lastSampleAt: null }));
    const { default: Page } = await import('./page');
    render(<Suspense fallback={null}><Page params={params} /></Suspense>);
    expect(await screen.findByText(/Dữ liệu thật/)).toBeTruthy();
    expect(screen.queryByText(/mô phỏng/)).toBeNull();
  });
  it('stepping into the current month/year clears `date` from the URL; stepping away keeps it', async () => {
    const { default: Page } = await import('./page');
    for (const [q, label, expected] of [
      ['range=month&date=2024-12-01', 'Tháng sau', '/sites/1/monitoring?range=month'],
      ['range=year&date=2024-01-01', 'Năm sau', '/sites/1/monitoring?range=year'],
      ['range=month&date=2025-01-01', 'Tháng trước', '/sites/1/monitoring?range=month&date=2024-12-01'],
    ] as const) {
      search = q; replace.mockReset(); cleanup();
      daySummary.mockReturnValue(summary());
      render(<Suspense fallback={null}><Page params={params} /></Suspense>);
      fireEvent.click(await screen.findByLabelText(label));
      expect(replace).toHaveBeenCalledWith(expected, { scroll: false });
    }
  });
  it('error-state header also clears `date` when stepping into the current month', async () => {
    search = 'range=month&date=2024-12-01';
    daySummary.mockReturnValue({ isPending: false, error: new Error('x'), data: undefined, refetch: vi.fn() });
    const { default: Page } = await import('./page');
    render(<Suspense fallback={null}><Page params={params} /></Suspense>);
    fireEvent.click(await screen.findByLabelText('Tháng sau'));
    expect(replace).toHaveBeenCalledWith('/sites/1/monitoring?range=month', { scroll: false });
  });
});
