// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/core';

const api = vi.fn();
const uploadFile = vi.fn(async () => ({}));
const downloadFile = vi.fn(async () => undefined);
vi.mock('@/core/files/filesApi', async (orig) => ({ ...(await orig<typeof import('@/core/files/filesApi')>()), uploadFile: (...a: unknown[]) => (uploadFile as (...x: unknown[]) => unknown)(...a), downloadFile: (...a: unknown[]) => (downloadFile as (...x: unknown[]) => unknown)(...a) }));
let perms = ['customers:read', 'customers:activity_write', 'sites:stage_write', 'files:read', 'files:write'];
vi.mock('@/lib/api/client', async (orig) => ({ ...(await orig<typeof import('@/lib/api/client')>()), api: (...a: unknown[]) => api(...a) }));
vi.mock('@/lib/api/auth', async (orig) => ({ ...(await orig<typeof import('@/lib/api/auth')>()), useAuth: () => ({ user: { id: '5', permissions: perms } }) }));

const dates = (over: Record<string, unknown> = {}) => ({ tu_van: null, khao_sat: null, bao_gia: null, lap_dat: null, van_hanh: null, bao_tri: null, ...over });
let journey: Record<string, unknown>;
const baseJourney = () => ({
  customerId: '9', truncated: false,
  sites: [{ id: '7', code: 'LA1', name: 'Long An 1', lifecycleStage: 'van_hanh', commissioningDate: '2024-03-05', projectPath: '/projects/7',
    stageDates: dates({ khao_sat: { enteredAt: '2024-01-10T00:00:00.000Z', estimated: false }, van_hanh: { enteredAt: '2024-03-05T00:00:00.000Z', estimated: true }, bao_tri: { enteredAt: '2025-01-01T00:00:00.000Z', estimated: false } }) },
    { id: '8', code: 'LA2', name: 'Long An 2', lifecycleStage: 'tu_van', commissioningDate: null, projectPath: '/projects/8', isDraft: true, stageDates: dates() }],
  events: [
    { key: 'activity:1', kind: 'activity', occurredAt: '2024-01-02T00:00:00.000Z', siteId: null, title: 'Gọi điện', detail: 'Khách quan tâm', actor: { id: '3', fullName: 'Admin' }, source: 'demo', ref: { activityId: '1' }, meta: { activityType: 'goi_dien' } },
    { key: 'stage:2', kind: 'stage_changed', occurredAt: '2024-01-10T00:00:00.000Z', siteId: '7', title: 'Chuyển giai đoạn: Tư vấn → Khảo sát (Long An 1)', detail: null, actor: null, source: 'demo', ref: { siteId: '7' }, meta: { fromStage: 'tu_van', toStage: 'khao_sat' } },
    { key: 'ticket:8', kind: 'ticket', occurredAt: '2025-01-12T00:00:00.000Z', siteId: '8', title: 'Phiếu site khác', detail: 'BT-8', actor: null, source: 'system', simulated: true, ref: { ticketId: '8' }, meta: { status: 'moi_tao' } },
    { key: 'alert:3', kind: 'alert', occurredAt: '2025-01-10T03:00:00.000Z', siteId: '7', title: 'Sản lượng giảm', detail: null, actor: null, source: 'system', ref: { alertId: '3' }, meta: { severity: 'cao' } },
    { key: 'activity:4', kind: 'activity', occurredAt: '2025-01-15T08:30:00.000Z', siteId: '7', title: 'Ghi chú', detail: 'Của tôi', actor: { id: '5', fullName: 'Tôi' }, source: 'manual', ref: { activityId: '4', siteId: '7' }, meta: { activityType: 'ghi_chu' } },
  ],
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-14T05:00:00.000Z')); // real "today" (org demo clock stays 20/01/2025)
  journey = baseJourney();
  api.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/customers/9/journey') return journey;
    if (url === '/auth/me') return { orgNow: '2025-01-20T05:00:00.000Z', demoNow: '2025-01-20T05:00:00.000Z' };
    if (url.startsWith('/files?entityType=customer_activity&entityId=4')) return { items: [{ id: '90', originalName: 'bien-ban.pdf', fileSize: 2048, createdAt: '2025-01-15T00:00:00.000Z' }], total: 1 };
    if (url.startsWith('/files')) return { items: [], total: 0 };
    if (url === '/sites/7/stage-transitions' && init?.method === 'POST') return { id: '10' };
    if (url === '/customers/9/activities' && init?.method === 'POST') return { id: '11', customerId: '9', siteId: null, type: 'goi_dien', occurredAt: '', note: null, source: 'manual', actor: null, createdAt: '', updatedAt: '' };
    return {};
  });
});
afterEach(() => { vi.useRealTimers(); cleanup(); api.mockReset(); uploadFile.mockClear(); downloadFile.mockClear(); vi.restoreAllMocks(); perms = ['customers:read', 'customers:activity_write', 'sites:stage_write', 'files:read', 'files:write']; });

async function section() {
  const { JourneySection } = await import('./JourneySection');
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const spy = vi.spyOn(qc, 'invalidateQueries');
  render(<QueryClientProvider client={qc}><ToastProvider><JourneySection customerId="9" /></ToastProvider></QueryClientProvider>);
  await screen.findAllByRole('link', { name: /Mở công trình/ });
  return spy;
}
const calls = (m: string) => api.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === m);

describe('customer journey', () => {
  it('renders sites with stage dates (estimated ~, unknown —), link, and the timeline in order with mô phỏng marks', async () => {
    await section();
    const strip = screen.getAllByLabelText('Các giai đoạn của công trình')[0];
    const cells = within(strip).getAllByRole('listitem').map((li) => li.textContent);
    expect(cells[1]).toContain('10/01/2024');
    expect(cells[4]).toContain('~05/03/2024');
    expect(cells[0]).toContain('—');
    expect(cells[5]).toBe('Bảo trì—'); // no date after the current stage, even if one exists
    expect(within(strip).getByText('~05/03/2024').getAttribute('title')).toBe('ước tính');
    expect((screen.getAllByRole('link', { name: /Mở công trình/ })[0] as HTMLAnchorElement).getAttribute('href')).toBe('/projects/7');
    const dateOrder = Array.from(document.querySelectorAll('ol[role="list"] > li')).map((li) => li.textContent ?? '');
    const idx = ['Khách quan tâm', 'Chuyển giai đoạn', 'Sản lượng giảm', 'Của tôi'].map((t) => dateOrder.findIndex((x) => x.includes(t)));
    expect(idx).toEqual([...idx].sort((a, b) => a - b));
    expect(idx.every((i) => i >= 0)).toBe(true);
    expect(screen.getAllByText('mô phỏng')).toHaveLength(3); // 2 demo rows + 1 simulated ticket
    expect(screen.getByText('Cao')).toBeTruthy();
    expect(screen.getAllByText('Gọi điện').length).toBeGreaterThanOrEqual(1);
  });
  it('site cards show mô phỏng only for simulated sites, never for vendor or unmarked ones', async () => {
    const [a, b] = (journey.sites as Record<string, unknown>[]);
    journey.sites = [{ ...a, telemetrySource: 'simulated' }, { ...b, telemetrySource: 'vendor' }, { ...b, id: '9', name: 'Không rõ', telemetrySource: undefined }];
    await section();
    const cards = screen.getAllByTestId('journey-site');
    expect(within(cards[0]).getByText('mô phỏng')).toBeTruthy();
    expect(within(cards[1]).queryByText('mô phỏng')).toBeNull();
    expect(within(cards[2]).queryByText('mô phỏng')).toBeNull();
  });
  it('shows the truncation note', async () => {
    journey.truncated = true;
    await section();
    expect(screen.getByText(/một số sự kiện cũ hơn đã được ẩn/)).toBeTruthy();
  });
  it('permission: no write → no add/stage/edit controls', async () => {
    perms = ['customers:read'];
    await section();
    expect(screen.queryByRole('button', { name: /Thêm hoạt động/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Chuyển giai đoạn' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sửa hoạt động' })).toBeNull();
  });
  it('edit/delete only on my own manual activity', async () => {
    await section();
    expect(screen.getAllByRole('button', { name: 'Sửa hoạt động' })).toHaveLength(1);
  });
  it('activity dialog defaults the date to the REAL today (not the demo clock) and posts the activity + invalidates the journey', async () => {
    const spy = await section();
    fireEvent.click(screen.getByRole('button', { name: /Thêm hoạt động/ }));
    const date = (await screen.findByLabelText(/^Ngày/)) as HTMLInputElement;
    await waitFor(() => expect(date.value).toBe('14/12/2026'));
    fireEvent.change(screen.getByLabelText(/Loại hoạt động/), { target: { value: 'gap_mat' } });
    fireEvent.change(screen.getByLabelText('Ghi chú'), { target: { value: ' Họp tại site ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu hoạt động' }));
    await waitFor(() => expect(calls('POST')).toHaveLength(1));
    const [url, init] = calls('POST')[0];
    expect(url).toBe('/customers/9/activities');
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ type: 'gap_mat', occurredAt: '2026-12-13T17:00:00.000Z', siteId: null, note: 'Họp tại site' });
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['journey'] }));
  });
  it('stage dialog posts the transition and invalidates site + journey queries', async () => {
    const spy = await section();
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển giai đoạn' }));
    fireEvent.change(await screen.findByLabelText(/Giai đoạn mới/), { target: { value: 'bao_tri' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Chuyển giai đoạn' }).at(-1)!);
    await waitFor(() => expect(calls('POST')).toHaveLength(1));
    const [url, init] = calls('POST')[0];
    expect(url).toBe('/sites/7/stage-transitions');
    expect(JSON.parse((init as RequestInit).body as string)).toMatchObject({ toStage: 'bao_tri', enteredAt: '2026-12-13T17:00:00.000Z', note: null });
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['sites'] }));
    expect(spy).toHaveBeenCalledWith({ queryKey: ['journey'] });
  });
  it('stage dialog shows the API 409 message', async () => {
    const { HttpError } = await import('@/lib/api/client');
    api.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/customers/9/journey') return journey;
      if (url === '/auth/me') return { orgNow: '2025-01-20T05:00:00.000Z', demoNow: null };
      if (init?.method === 'POST') throw new HttpError(409, 'Công trình đã ở giai đoạn này');
      return { items: [], total: 0 };
    });
    await section();
    fireEvent.click(screen.getAllByRole('button', { name: 'Chuyển giai đoạn' })[0]);
    fireEvent.change(await screen.findByLabelText(/Giai đoạn mới/), { target: { value: 'bao_tri' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Chuyển giai đoạn' }).at(-1)!);
    expect((await screen.findByRole('alert')).textContent).toBe('Công trình đã ở giai đoạn này');
  });

  it('stage event shows the transition once; draft sites have no stage action', async () => {
    await section();
    expect(screen.getAllByText(/Tư vấn/).filter((n) => n.closest('ol[role="list"] li') && /Chuyển giai đoạn:/.test(n.closest('li')!.textContent ?? '')).length).toBeGreaterThan(0);
    const stageRow = Array.from(document.querySelectorAll('ol[role="list"] > li')).find((li) => /Chuyển giai đoạn:/.test(li.textContent ?? ''))!;
    expect((stageRow.textContent!.match(/Khảo sát/g) ?? []).length).toBe(1);
    // only the non-draft site (Long An 1) has the button
    expect(screen.getAllByRole('button', { name: 'Chuyển giai đoạn' })).toHaveLength(1);
  });
  it('site filter keeps customer-level (no site) events and hides other sites', async () => {
    await section();
    fireEvent.change(screen.getByLabelText(/Công trình/), { target: { value: '8' } });
    expect(screen.queryByText('Sản lượng giảm')).toBeNull();
    expect(screen.getByText('Phiếu site khác')).toBeTruthy();
    expect(screen.getByText('Khách quan tâm')).toBeTruthy(); // activity with siteId null stays
    const { visibleEvents } = await import('./journeyLogic');
    expect(visibleEvents(journey.events as never, '7').map((e) => e.key)).toContain('activity:1');
  });
  it('edits my own activity keeping its time-of-day, and deletes the right row', async () => {
    await section();
    fireEvent.click(screen.getByRole('button', { name: 'Sửa hoạt động' }));
    expect(await screen.findByRole('heading', { name: 'Sửa hoạt động' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Ghi chú', { selector: 'textarea' }), { target: { value: 'Đã sửa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu hoạt động' }));
    await waitFor(() => expect(calls('PATCH')).toHaveLength(1));
    const [url, init] = calls('PATCH')[0];
    expect(url).toBe('/customers/9/activities/4');
    expect(JSON.parse((init as RequestInit).body as string)).toMatchObject({ note: 'Đã sửa', occurredAt: '2025-01-15T08:30:00.000Z' });
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Sửa hoạt động' })).toBeNull());
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Xóa hoạt động' }));
    await waitFor(() => expect(calls('DELETE')).toHaveLength(1));
    expect(calls('DELETE')[0][0]).toBe('/customers/9/activities/4');
  });
  it('attachments: creating with a file uploads to customer_activity/<new id>; the row lists and downloads files', async () => {
    await section();
    fireEvent.click(screen.getByRole('button', { name: /Thêm hoạt động/ }));
    await screen.findByLabelText(/^Ngày/);
    const file = new File(['x'], 'anh.png', { type: 'image/png' });
    fireEvent.change(screen.getByTestId('activity-file-input'), { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu hoạt động' }));
    await waitFor(() => expect(uploadFile).toHaveBeenCalledTimes(1));
    expect(uploadFile).toHaveBeenCalledWith(file, expect.objectContaining({ entityType: 'customer_activity', entityId: '11', module: 'customers' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Thêm hoạt động' })).toBeNull());
    // list + download through the existing AttachmentList
    const row = screen.getByText('Của tôi').closest('li')!;
    fireEvent.click(within(row).getByRole('button', { name: /Tệp đính kèm/ }));
    fireEvent.click(await within(row).findByRole('button', { name: 'Tải xuống bien-ban.pdf' }));
    expect(downloadFile).toHaveBeenCalledWith(expect.objectContaining({ id: '90' }));
  });
  it('a failed upload keeps the activity and the dialog switches to edit mode', async () => {
    uploadFile.mockRejectedValueOnce(new Error('boom'));
    await section();
    fireEvent.click(screen.getByRole('button', { name: /Thêm hoạt động/ }));
    await screen.findByLabelText(/^Ngày/);
    fireEvent.change(screen.getByTestId('activity-file-input'), { target: { files: [new File(['x'], 'a.png')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu hoạt động' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Đã lưu hoạt động nhưng không tải lên được: a.png/);
    expect(screen.getByRole('heading', { name: 'Sửa hoạt động' })).toBeTruthy();
    expect(calls('POST')).toHaveLength(1);
  });
  it('stage date: earlier than the latest recorded entry is blocked; the same day sends that exact instant', async () => {
    await section();
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển giai đoạn' }));
    fireEvent.change(await screen.findByLabelText(/Giai đoạn mới/), { target: { value: 'lap_dat' } });
    const date = screen.getByLabelText(/Ngày chuyển/);
    // latest non-estimated entry of Long An 1 = bao_tri 01/01/2025
    fireEvent.change(date, { target: { value: '31/12/2024' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Chuyển giai đoạn' }).at(-1)!);
    expect((await screen.findByRole('alert')).textContent).toMatch(/không được trước 01\/01\/2025/);
    expect(calls('POST')).toHaveLength(0);
    fireEvent.change(date, { target: { value: '01/01/2025' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Chuyển giai đoạn' }).at(-1)!);
    await waitFor(() => expect(calls('POST')).toHaveLength(1));
    expect(JSON.parse((calls('POST')[0][1] as RequestInit).body as string).enteredAt).toBe('2025-01-01T00:00:00.000Z');
  });
});
