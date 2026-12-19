// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AlertPermission, type AlertAnalysisDto, type AlertDto } from '@dt/shared';

const NAME = '<img src=x onerror=alert(1)>Nhà máy <b>A</b>';
const mkAlert = (id: string, extra: Partial<AlertDto> = {}) => ({
  id, siteId: '3', siteName: id === '7' ? NAME : `Site ${id}`, siteSlug: 'a', deviceCode: 'INV-02', type: 'output_drop', severity: 'cao', status: 'mo', title: `Tiêu đề ${id}`, description: 'Mô tả',
  detectedAt: '2025-01-20T02:24:00Z', changePercent: -18.7, detail: { type: 'output_drop', dropPercent: 18.7, baselineDays: 7 }, seenAt: null, latestAnalysisId: `a${id}`, ...extra,
}) as unknown as AlertDto;
const mkAnalysis = (alertId: string) => ({
  id: `a${alertId}`, alertId, version: 1, cause: `Nguyên nhân ${alertId}`, evidenceSummary: `Tóm tắt ${alertId}`, confidence: 0.86, explanation: `Giải thích ${alertId}`, recommendations: [{ step: 1, text: 'B1' }, { step: 2, text: 'B2' }, { step: 3, text: 'B3' }],
  analyzerVersion: 'fixture-v1', window: { date: '2025-01-20', start: '2025-01-19T17:00:00Z', end: '2025-01-20T05:00:00Z', timezone: 'UTC+7' }, coverage: { currentPct: 98, baselineDays: 7 },
  evidence: [{ key: 'inverter_energy', metric: 'Sản lượng', baseline: 10, current: 8, unit: 'kWh', changePercent: -20, window: { date: '2025-01-20', start: '2025-01-19T17:00:00Z', end: '2025-01-20T05:00:00Z', timezone: 'UTC+7' }, coveragePct: 97 }],
  createdAt: '2025-01-20T02:30:00Z', simulated: true,
}) as unknown as AlertAnalysisDto;

let search = '';
const refetchNow = vi.fn();
const okNow = { now: new Date('2025-01-20T05:45:00Z'), ready: true, error: false, refetch: refetchNow };
let orgNow: { now: Date | null; ready: boolean; error: boolean; refetch: () => void } = okNow;
const push = vi.fn();
const replace = vi.fn();
const lastFilters = vi.fn();
const ticketMutate = vi.fn();
let alerts = [mkAlert('7'), mkAlert('8')];
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, push }), useSearchParams: () => new URLSearchParams(search) }));
const q = <T,>(data: T) => ({ data, isPending: false, isError: false, refetch: vi.fn() });
const runMutate = vi.fn();
const detectMutate = vi.fn();
const toastFn = vi.fn();
let runPending = false;
let detectPending = false;
let denied: string[] = [];
const refetchSites = vi.fn();
const twoSites = { data: { items: [{ id: '3', name: 'Site 3' }, { id: '4', name: 'Site 4' }] }, isPending: false, isError: false, refetch: refetchSites };
let sitesState: { data: { items: { id: string; name: string }[] } | undefined; isPending: boolean; isError: boolean; refetch: () => void } = twoSites;
const mut = () => ({ mutate: vi.fn(), isPending: false });
vi.mock('@/lib/api/hooks', () => ({
  useSites: () => sitesState, useSiteDetail: () => q(undefined),
  useAlerts: (f: unknown) => { lastFilters(f); return { ...q({ items: alerts, total: alerts.length, lastDetectionAt: '2025-01-20T03:30:00Z' }), isFetching: false }; },
  useAlert: () => q(undefined),
  useAlertAnalyses: (id: string) => ({ ...q({ items: id ? [mkAnalysis(id)] : [], total: 1 }), isSuccess: true }),
  useRunAlertAnalysis: () => ({ mutate: runMutate, isPending: runPending }), useDetectSite: () => ({ mutate: detectMutate, isPending: detectPending }), useMarkAlertSeen: mut,
  useCreateTicketFromAlert: () => ({ mutate: ticketMutate, isPending: false }),
  useIsDemoOrg: () => true,
  useOrgNow: () => orgNow,
}));
vi.mock('@/core', async (orig) => ({ ...(await orig<typeof import('@/core')>()), useToast: () => ({ toast: toastFn }), usePermission: (code: string) => !denied.includes(code), Can: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

beforeEach(() => { sitesState = twoSites; runPending = false; detectPending = false; denied = []; orgNow = okNow; search = ''; alerts = [mkAlert('7'), mkAlert('8')]; });
afterEach(() => { cleanup(); vi.clearAllMocks(); });
describe('alerts-analysis page', () => {
  it('auto-selects the first row, shows the always-visible panel and queries the default 7-day range', async () => {
    const { default: Page } = await import('./page');
    render(<Page />);
    expect(screen.getByText('Phân tích sự cố')).toBeTruthy();
    expect(screen.getByText('Nguyên nhân chính:')).toBeTruthy();
    expect(screen.getAllByText(/Nguyên nhân 7/).length).toBeGreaterThan(0);
    expect(screen.getByText('AI hỗ trợ')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Đóng/ })).toBeNull();
    expect(screen.queryByText('mô phỏng')).toBeNull(); // demo org: org-level marker only
    expect(screen.getByText('Danh sách cảnh báo (2)')).toBeTruthy();
    expect(screen.getByText('Cập nhật: 20/01/2025 10:30')).toBeTruthy();
    expect(lastFilters).toHaveBeenLastCalledWith(expect.objectContaining({ from: '2025-01-13T17:00:00.000Z', to: '2025-01-20T17:00:00.000Z', sort: 'detectedAt', page: 1, pageSize: 8 }));
  });
  it('the Công trình cell links to the công trình page and a click on it does not select the row', async () => {
    const { default: Page } = await import('./page');
    render(<Page />);
    const a = screen.getByRole('link', { name: 'Site 8' }) as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe('/projects/3');
    fireEvent.click(a);
    expect(replace).not.toHaveBeenCalled();
  });
  it('keeps "–" (no link) when an alert has no siteName', async () => {
    alerts = [mkAlert('8', { siteName: null as never, siteId: null as never })];
    const { default: Page } = await import('./page');
    render(<Page />);
    expect(screen.queryByRole('link', { name: /Site/ })).toBeNull();
  });
  it('shows an error with "Thử lại" when the org clock fails to load', async () => {
    orgNow = { now: null, ready: false, error: true, refetch: refetchNow };
    const { default: Page } = await import('./page');
    render(<Page />);
    expect(screen.getByText('Không tải được thông tin tổ chức.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Thử lại/ }));
    expect(refetchNow).toHaveBeenCalled();
    expect(screen.queryByText('Phân tích sự cố')).toBeNull();
  });
  it('hides the evidence table behind "Xem bằng chứng"', async () => {
    const { default: Page } = await import('./page');
    render(<Page />);
    expect(screen.queryByRole('table', { name: 'Bằng chứng' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Xem bằng chứng/ }));
    expect(screen.getByRole('table', { name: 'Bằng chứng' })).toBeTruthy();
  });
  it('analyses the alert given by ?alert= instead of the first row', async () => {
    search = 'alert=8';
    const { default: Page } = await import('./page');
    render(<Page />);
    expect(screen.getAllByText(/Nguyên nhân 8/).length).toBeGreaterThan(0);
  });
  it('"Đặt lại bộ lọc" restores the default range and filters', async () => {
    const { default: Page } = await import('./page');
    render(<Page />);
    fireEvent.change(screen.getByLabelText('Mức độ'), { target: { value: 'cao' } });
    expect(lastFilters).toHaveBeenLastCalledWith(expect.objectContaining({ severity: 'cao' }));
    fireEvent.click(screen.getByRole('button', { name: /Đặt lại bộ lọc/ }));
    expect(lastFilters).toHaveBeenLastCalledWith(expect.objectContaining({ severity: '', from: '2025-01-13T17:00:00.000Z' }));
  });
  it('"Tạo phiếu bảo trì" posts {alertId, analysisId} and lands on the ticket in /maintenance (a reopened ticket too)', async () => {
    // The API is idempotent per alert: an existing open ticket comes back unchanged, so the web only ever navigates to the returned id.
    ticketMutate.mockImplementation((_v, o) => o.onSuccess({ id: '55' }));
    const { default: Page } = await import('./page');
    render(<Page />);
    fireEvent.click(screen.getByRole('button', { name: /Tạo phiếu bảo trì/ }));
    fireEvent.click(screen.getByRole('button', { name: /Tạo phiếu bảo trì/ }));
    expect(ticketMutate).toHaveBeenCalledTimes(2);
    expect(ticketMutate.mock.calls[0][0]).toEqual({ alertId: '7', analysisId: 'a7' });
    expect(push).toHaveBeenNthCalledWith(1, '/maintenance?ticket=55');
    expect(push).toHaveBeenNthCalledWith(2, '/maintenance?ticket=55');
  });
  it('renders user-controlled text literally (escaped), never as HTML', async () => {
    const { default: Page } = await import('./page');
    const { container } = render(<Page />);
    expect(container.querySelector('img')).toBeNull();
    expect([...container.querySelectorAll('b')].some((b) => b.textContent === 'A')).toBe(false);
    expect(screen.getAllByText((t) => t.includes('<img src=x onerror=alert(1)>Nhà máy <b>A</b>')).length).toBeGreaterThan(0);
  });
  describe('⋮ analysis menu', () => {
    const openMenu = async () => {
      const { default: Page } = await import('./page');
      render(<Page />);
      fireEvent.click(screen.getByRole('button', { name: 'Thao tác phân tích' }));
    };
    it('"Phân tích lại" and "Chạy phát hiện" fire their mutations', async () => {
      await openMenu();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Phân tích lại' }));
      expect(runMutate).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button', { name: 'Thao tác phân tích' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Chạy phát hiện' }));
      expect(detectMutate).toHaveBeenCalledWith('3', expect.any(Object));
    });
    it('hides each action when its permission is denied', async () => {
      denied = [AlertPermission.ANALYZE];
      await openMenu();
      expect(screen.queryByRole('menuitem', { name: 'Phân tích lại' })).toBeNull();
      expect(screen.getByRole('menuitem', { name: 'Chạy phát hiện' })).toBeTruthy();
      cleanup();
      denied = [AlertPermission.WRITE];
      await openMenu();
      expect(screen.getByRole('menuitem', { name: 'Phân tích lại' })).toBeTruthy();
      expect(screen.queryByRole('menuitem', { name: 'Chạy phát hiện' })).toBeNull();
      cleanup();
      denied = [AlertPermission.ANALYZE, AlertPermission.WRITE];
      const { default: Page } = await import('./page');
      render(<Page />);
      expect(screen.queryByRole('button', { name: 'Thao tác phân tích' })).toBeNull();
    });
    it('shows a role=status pending message while a run is pending and disables the item', async () => {
      runPending = true;
      await openMenu();
      expect(screen.getByRole('status').textContent).toContain('Đang phân tích lại');
      expect(screen.getByRole('menuitem', { name: 'Phân tích lại' }).getAttribute('aria-disabled')).toBe('true');
      cleanup();
      runPending = false; detectPending = true;
      await openMenu();
      expect(screen.getByRole('status').textContent).toContain('Đang chạy phát hiện');
    });
    it('reports errors through a toast', async () => {
      detectMutate.mockImplementation((_t: string, o: { onError: () => void }) => o.onError());
      await openMenu();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Chạy phát hiện' }));
      expect(toastFn).toHaveBeenCalledWith(expect.objectContaining({ title: 'Không chạy được phát hiện', tone: 'error' }));
    });
  });
  describe('zero alerts', () => {
    it('shows "Chạy phát hiện" in the empty card and fires detect for the first site', async () => {
      alerts = [];
      const { default: Page } = await import('./page');
      render(<Page />);
      fireEvent.click(screen.getByRole('button', { name: 'Chạy phát hiện' }));
      expect(detectMutate).toHaveBeenCalledWith('3', expect.any(Object));
    });
    it('shows the pending status while detecting', async () => {
      alerts = []; detectPending = true;
      const { default: Page } = await import('./page');
      render(<Page />);
      expect(screen.getByRole('status').textContent).toContain('Đang chạy phát hiện');
    });
    it('hides the button without write permission', async () => {
      alerts = []; denied = [AlertPermission.WRITE];
      const { default: Page } = await import('./page');
      render(<Page />);
      expect(screen.queryByRole('button', { name: 'Chạy phát hiện' })).toBeNull();
    });
      it('while sites load: the button is disabled and loading', async () => {
      alerts = []; sitesState = { ...twoSites, data: undefined, isPending: true };
      const { default: Page } = await import('./page');
      render(<Page />);
      const btn = screen.getByRole('button', { name: /Đang xử lý/ }) as HTMLButtonElement;
      expect(btn.disabled).toBe(true);
      fireEvent.click(btn);
      expect(detectMutate).not.toHaveBeenCalled();
    });
    it('sites request failed: error line and "Thử lại" calls refetch, no detect button', async () => {
      alerts = []; sitesState = { ...twoSites, data: undefined, isError: true };
      const { default: Page } = await import('./page');
      render(<Page />);
      expect(screen.getByText('Không tải được danh sách công trình.')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Chạy phát hiện' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
      expect(refetchSites).toHaveBeenCalledTimes(1);
    });
    it('zero sites: explains and offers no detect button', async () => {
      alerts = []; sitesState = { ...twoSites, data: { items: [] } };
      const { default: Page } = await import('./page');
      render(<Page />);
      expect(screen.getByText('Chưa có công trình — thêm công trình trước khi chạy phát hiện.')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Chạy phát hiện' })).toBeNull();
    });
    it('a site filter takes precedence over the first site', async () => {
      alerts = [];
      const { default: Page } = await import('./page');
      render(<Page />);
      fireEvent.change(screen.getByLabelText('Công trình'), { target: { value: '4' } });
      fireEvent.click(screen.getByRole('button', { name: 'Chạy phát hiện' }));
      expect(detectMutate).toHaveBeenCalledWith('4', expect.any(Object));
    });
    it('?siteId= pre-filters to that site and the chip clears it', async () => {
      alerts = []; search = 'siteId=4';
      const { default: Page } = await import('./page');
      render(<Page />);
      expect(lastFilters).toHaveBeenLastCalledWith(expect.objectContaining({ siteId: '4' }));
      fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc công trình' }));
      expect(lastFilters).toHaveBeenLastCalledWith(expect.objectContaining({ siteId: '' }));
      expect(replace).toHaveBeenLastCalledWith('/alerts-analysis');
    });
    it('selecting an alert keeps ?siteId= in the URL; clearing the site keeps the alert but drops siteId', async () => {
      alerts = [mkAlert('7'), mkAlert('8')]; search = 'siteId=4';
      const { default: Page } = await import('./page');
      render(<Page />);
      fireEvent.click(screen.getAllByRole('row')[2]);
      expect(replace).toHaveBeenLastCalledWith(expect.stringMatching(/^\/alerts-analysis\?alert=\d+&siteId=4$/));
      search = 'alert=7&siteId=4';
      cleanup(); render(<Page />);
      fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc công trình' }));
      expect(replace).toHaveBeenLastCalledWith('/alerts-analysis?alert=7');
    });
    it('does not fire a second detect while one is pending', async () => {
      alerts = []; detectPending = true;
      const { default: Page } = await import('./page');
      render(<Page />);
      fireEvent.click(screen.getByRole('button', { name: /Đang xử lý/ }));
      expect(detectMutate).not.toHaveBeenCalled();
    });
  });
});
