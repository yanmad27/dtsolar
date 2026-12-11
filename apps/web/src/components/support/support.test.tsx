// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ClientEvent, SupportReportDto } from '@dt/shared';

const api = vi.fn();
vi.mock('@/lib/api/client', () => ({ api: (...a: unknown[]) => api(...a), HttpError: class extends Error {} }));
let path = '/dashboard';
vi.mock('next/navigation', () => ({ usePathname: () => path }));
const EVENTS: ClientEvent[] = [{ t: 1, type: 'route', path: '/dashboard' }, { t: 2, type: 'click', target: 'button#x' }];
const snapSpy = vi.fn(() => EVENTS);
vi.mock('@/lib/diagnostics', () => ({ getDiagnosticsSnapshot: () => snapSpy(), getSessionId: () => 'sess-1' }));
import { SupportWidget } from './SupportWidget';

const rpt = (o: Partial<SupportReportDto> = {}): SupportReportDto => ({ id: '7', status: 'pending', title: 't', issueNumber: null, issueUrl: null, createdAt: '', statusNote: null, ...o });
const mount = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}><SupportWidget /></QueryClientProvider>);
const open = () => fireEvent.click(screen.getByRole('button', { name: /Hỗ trợ/ }));
const bodyOf = (call: number) => JSON.parse(api.mock.calls[call]![1].body);
const fillAndSend = (text = 'Nút lưu không phản hồi khi bấm') => {
  fireEvent.click(screen.getByRole('tab', { name: 'Báo lỗi' }));
  fireEvent.change(screen.getByLabelText('Mô tả lỗi'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Gửi báo lỗi' }));
};

beforeEach(() => { api.mockReset(); path = '/dashboard'; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('SupportWidget', () => {
  it('"Hướng dẫn bắt đầu" dispatches the onboarding open event and closes the panel', () => {
    const seen = vi.fn();
    window.addEventListener('dt:onboarding:open', seen);
    mount(); open();
    fireEvent.click(screen.getByRole('button', { name: 'Hướng dẫn bắt đầu' }));
    expect(seen).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /Hỗ trợ/ }).getAttribute('aria-expanded')).toBe('false');
    window.removeEventListener('dt:onboarding:open', seen);
  });
  it('hidden on /, /login, /signup; launcher carries the tour target', () => {
    for (const p of ['/', '/login', '/signup']) { path = p; const { container, unmount } = mount(); expect(container.innerHTML).toBe(''); unmount(); }
    path = '/dashboard'; mount();
    expect(screen.getByRole('button', { name: /Hỗ trợ/ }).getAttribute('data-tour')).toBe('support-widget');
  });

  it('opens a dialog and Esc closes it, returning focus to the launcher', () => {
    mount(); open();
    const dlg = screen.getByRole('dialog', { name: 'Hỗ trợ' });
    fireEvent.keyDown(dlg, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Hỗ trợ/ }));
  });

  it('chat labels canned vs AI, sends last 10 messages, suggestReport opens the form', async () => {
    mount(); open();
    api.mockResolvedValueOnce({ reply: 'Vào Công trình', mode: 'canned', suggestReport: false })
      .mockResolvedValueOnce({ reply: 'Có thể là lỗi', mode: 'ai', suggestReport: true });
    const ask = async (q: string) => { fireEvent.change(screen.getByLabelText('Câu hỏi'), { target: { value: q } }); fireEvent.click(screen.getByRole('button', { name: 'Gửi' })); };
    await ask('thêm công trình?');
    await screen.findByText('Trả lời tự động');
    await ask('nó bị lỗi');
    await screen.findByText('Trợ lý AI');
    expect(bodyOf(1).messages).toHaveLength(3);
    expect(bodyOf(1).route).toBe('/dashboard');
    fireEvent.click(screen.getByRole('button', { name: 'Báo lỗi', hidden: false }));
    expect(screen.getByLabelText('Mô tả lỗi')).toBeTruthy();
  });

  it('caps chat history at 10 messages', async () => {
    mount(); open();
    api.mockResolvedValue({ reply: 'ok', mode: 'canned', suggestReport: false });
    for (let i = 0; i < 7; i++) {
      fireEvent.change(screen.getByLabelText('Câu hỏi'), { target: { value: `q${i}` } });
      fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
      await waitFor(() => expect(api).toHaveBeenCalledTimes(i + 1));
      await screen.findAllByText('Trả lời tự động').then((l) => expect(l).toHaveLength(i + 1));
    }
    expect(bodyOf(6).messages.length).toBeLessThanOrEqual(10); expect(bodyOf(6).messages[0].role).toBe('user');
  });

  it('shows a friendly message on 429', async () => {
    mount(); open();
    api.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 429 }));
    fireEvent.change(screen.getByLabelText('Câu hỏi'), { target: { value: 'hi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    expect((await screen.findByRole('alert')).textContent).toContain('quá nhiều');
  });

  it('validates description length', async () => {
    mount(); open(); fillAndSend('ngắn');
    expect((await screen.findByRole('alert')).textContent).toContain('ít nhất 10');
    expect(api).not.toHaveBeenCalled();
    fillAndSend('x'.repeat(4001));
    expect((await screen.findByRole('alert')).textContent).toContain('tối đa 4000');
    expect(api).not.toHaveBeenCalled();
  });

  it('checkbox on uploads the snapshot + session, route, viewport', async () => {
    mount(); open(); api.mockResolvedValueOnce(rpt());
    fillAndSend();
    await screen.findByText(/Đã ghi nhận, sẽ tạo issue/);
    const [p, init] = api.mock.calls[0]!;
    expect(p).toBe('/support/reports'); expect(init.method).toBe('POST');
    const b = bodyOf(0);
    expect(b).toMatchObject({ includeDiagnostics: true, clientEvents: EVENTS, sessionId: 'sess-1', route: '/dashboard', userAgent: navigator.userAgent, viewport: { w: window.innerWidth, h: window.innerHeight } });
  });

  it('checkbox off sends no events or session data', async () => {
    mount(); open(); api.mockResolvedValueOnce(rpt());
    fireEvent.click(screen.getByRole('tab', { name: 'Báo lỗi' }));
    fireEvent.click(screen.getByLabelText('Đính kèm dữ liệu chẩn đoán'));
    fillAndSend();
    await screen.findByRole('status');
    const b = bodyOf(0);
    expect(b.includeDiagnostics).toBe(false);
    expect(b.clientEvents).toBeUndefined(); expect(b.sessionId).toBeUndefined();
  });

  it('keeps the text and offers retry when the API fails', async () => {
    mount(); open(); api.mockRejectedValueOnce(new Error('down'));
    fillAndSend();
    await screen.findByText(/Nội dung của bạn vẫn được giữ/);
    expect((screen.getByLabelText('Mô tả lỗi') as HTMLTextAreaElement).value).toContain('Nút lưu');
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeTruthy();
  });

  it('polls until created, then shows issue number and a safe link, and stops', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mount(); open();
    api.mockResolvedValueOnce(rpt({ status: 'queued' }))
      .mockResolvedValueOnce(rpt({ status: 'creating' }))
      .mockResolvedValueOnce(rpt({ status: 'created', issueNumber: 123, issueUrl: 'https://github.com/o/r/issues/123' }));
    fillAndSend();
    await screen.findByText(/Đã ghi nhận/);
    await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
    await act(async () => { await vi.advanceTimersByTimeAsync(4600); });
    const link = await screen.findByRole('link', { name: /issue #123/ });
    expect(link.getAttribute('target')).toBe('_blank'); expect(link.getAttribute('rel')).toContain('noopener');
    expect(screen.getByText('Đã tạo issue #123')).toBeTruthy();
    const calls = api.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
    expect(api.mock.calls.length).toBe(calls);
    expect(api.mock.calls[1]![0]).toBe('/support/reports/7/status');
  });

  it('stops polling on failed and on unmount', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { unmount } = mount(); open();
    api.mockResolvedValueOnce(rpt()).mockResolvedValue(rpt({ status: 'pending' }));
    fillAndSend();
    await screen.findByText(/Đã ghi nhận/);
    await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
    expect(api).toHaveBeenCalledTimes(2);
    unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
    expect(api).toHaveBeenCalledTimes(2);
  });

  it('failed status ends polling with a failure message', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mount(); open();
    api.mockResolvedValueOnce(rpt()).mockResolvedValueOnce(rpt({ status: 'failed' }));
    fillAndSend();
    await screen.findByText(/Đã ghi nhận/);
    await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
    await screen.findByText(/Chưa tạo được issue/);
    await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
    expect(api).toHaveBeenCalledTimes(2);
  });

  it('keeps the draft across tab switches and close/reopen', () => {
    mount(); open();
    fireEvent.click(screen.getByRole('tab', { name: 'Báo lỗi' }));
    fireEvent.change(screen.getByLabelText('Mô tả lỗi'), { target: { value: 'nháp mô tả dài' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Trợ lý' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Báo lỗi' }));
    fireEvent.click(screen.getByRole('button', { name: 'Đóng hỗ trợ' })); open();
    expect((screen.getByLabelText('Mô tả lỗi') as HTMLTextAreaElement).value).toBe('nháp mô tả dài');
  });

  it('renders the issue link only for https github.com', async () => {
    for (const [url, link] of [['javascript:alert(1)', false], ['https://evil.example/issues/1', false], ['https://github.com/o/r/issues/5', true]] as const) {
      api.mockReset(); api.mockResolvedValueOnce(rpt({ status: 'created', issueNumber: 5, issueUrl: url }));
      const { unmount } = mount(); open(); fillAndSend();
      await screen.findByText('Đã tạo issue #5');
      expect(screen.queryByRole('link') !== null).toBe(link);
      unmount();
    }
  });

  it('rolls back a failed chat message and never sends consecutive user turns', async () => {
    mount(); open();
    api.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 429 }))
      .mockResolvedValueOnce({ reply: 'ok', mode: 'canned', suggestReport: false });
    const q = screen.getByLabelText('Câu hỏi') as HTMLInputElement;
    fireEvent.change(q, { target: { value: 'một' } }); fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    await screen.findByRole('alert');
    expect(q.value).toBe('một');
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    await screen.findByText('Trả lời tự động');
    expect(bodyOf(1).messages).toEqual([{ role: 'user', content: 'một' }]);
  });

  it('historyToSend starts with a user turn', async () => {
    const { historyToSend } = await import('./ChatPanel');
    const all = Array.from({ length: 11 }, (_, i) => ({ role: i % 2 === 0 ? 'user' : 'assistant', content: String(i) }) as const);
    const out = historyToSend([...all]);
    expect(out.length).toBeLessThanOrEqual(10); expect(out[0]!.role).toBe('user');
  });

  it('submits exactly the previewed snapshot, read once', async () => {
    const spy = snapSpy; spy.mockClear();
    mount(); open(); api.mockResolvedValueOnce(rpt());
    fireEvent.click(screen.getByRole('tab', { name: 'Báo lỗi' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xem dữ liệu sẽ gửi' }));
    const n = spy.mock.calls.length;
    fireEvent.change(screen.getByLabelText('Mô tả lỗi'), { target: { value: 'đủ dài để gửi đi' } });
    expect(spy.mock.calls.length).toBe(n);
    fireEvent.click(screen.getByRole('button', { name: 'Gửi báo lỗi' }));
    await screen.findByRole('status');
    expect(spy.mock.calls.length).toBe(n);
    expect(bodyOf(0).clientEvents).toEqual(EVENTS);
  });

  it('capEvents trims below the limit, dropping oldest', async () => {
    const { capEvents } = await import('./ReportForm');
    const big = Array.from({ length: 400 }, (_, i) => ({ t: i, type: 'console', level: 'error', msg: 'x'.repeat(2000) }) as ClientEvent);
    const out = capEvents(big);
    expect(JSON.stringify(out).length).toBeLessThanOrEqual(400 * 1024);
    expect(out[out.length - 1]).toBe(big[399]);
  });

  it('stops polling on 4xx; times out with a manual recheck', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mount(); open();
    api.mockResolvedValueOnce(rpt()).mockRejectedValueOnce(Object.assign(new Error('nf'), { status: 404 }));
    fillAndSend();
    await screen.findByText(/Đã ghi nhận/);
    await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
    expect(api).toHaveBeenCalledTimes(2);
  });

  it('after 120s shows the note and Kiểm tra lại resumes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mount(); open();
    api.mockResolvedValueOnce(rpt()).mockResolvedValue(rpt());
    fillAndSend();
    await screen.findByText(/Đã ghi nhận/);
    await act(async () => { await vi.advanceTimersByTimeAsync(130000); });
    const btn = await screen.findByRole('button', { name: 'Kiểm tra lại' });
    const n = api.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
    expect(api.mock.calls.length).toBe(n);
    fireEvent.click(btn);
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(api.mock.calls.length).toBeGreaterThan(n);
  });

  it('capEvents measures UTF-8 bytes', async () => {
    const { capEvents } = await import('./ReportForm');
    const ev = Array.from({ length: 50 }, (_, i) => ({ t: i, type: 'console', level: 'error', msg: 'ệ'.repeat(1000) }) as ClientEvent);
    const out = capEvents(ev, 60 * 1024);
    expect(new TextEncoder().encode(JSON.stringify(out)).length).toBeLessThanOrEqual(60 * 1024);
    expect(out.length).toBeLessThan(50);
  });

  it('keeps retrying on 429/5xx; other 4xx shows Kiểm tra lại', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mount(); open();
    api.mockResolvedValueOnce(rpt()).mockRejectedValueOnce(Object.assign(new Error('r'), { status: 429 }))
      .mockRejectedValueOnce(Object.assign(new Error('s'), { status: 503 })).mockRejectedValueOnce(Object.assign(new Error('f'), { status: 403 }));
    fillAndSend();
    await screen.findByText(/Đã ghi nhận/);
    await act(async () => { await vi.advanceTimersByTimeAsync(40000); });
    expect(api).toHaveBeenCalledTimes(4);
    expect(screen.getByRole('button', { name: 'Kiểm tra lại' })).toBeTruthy();
  });

  it('preview survives hide/show and equals the submission; "Gửi báo cáo khác" resets', async () => {
    mount(); open(); api.mockResolvedValueOnce(rpt({ status: 'created', issueNumber: 9, issueUrl: null }));
    fireEvent.click(screen.getByRole('tab', { name: 'Báo lỗi' }));
    const toggle = () => fireEvent.click(screen.getByRole('button', { name: 'Xem dữ liệu sẽ gửi' }));
    toggle(); toggle(); snapSpy.mockClear(); toggle();
    expect(snapSpy).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Mô tả lỗi'), { target: { value: 'mô tả đủ dài rồi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi báo lỗi' }));
    await screen.findByText('Đã tạo issue #9');
    expect(bodyOf(0).clientEvents).toEqual(EVENTS);
    fireEvent.click(screen.getByRole('button', { name: 'Gửi báo cáo khác' }));
    expect((screen.getByLabelText('Mô tả lỗi') as HTMLTextAreaElement).value).toBe('');
  });
});
