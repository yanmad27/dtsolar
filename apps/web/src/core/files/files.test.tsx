// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AttachmentList, FileUpload, downloadFile, formatBytes, uploadFile, validateFile } from '@/core';
import { getAccessToken, setAccessToken, subscribeSession } from '@/lib/api/client';

const T = { entityType: 'customer', entityId: '7' };
const FILES = [
  { id: '11', module: 'documents', entityType: 'customer', entityId: '7', originalName: 'báo cáo.pdf', mimeType: 'application/pdf', fileSize: '1536', createdAt: '2025-01-20T03:00:00.000Z' },
  { id: '12', module: 'documents', entityType: 'customer', entityId: '7', originalName: 'anh.png', mimeType: 'image/png', fileSize: '2048000', createdAt: '2025-01-14T03:00:00.000Z' },
];
const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

class FakeXhr {
  static last: FakeXhr | undefined; static queue: number[] = []; static status = 201; static body: unknown = FILES[0];
  upload: { onprogress?: (e: unknown) => void } = {}; headers: Record<string, string> = {}; form?: FormData;
  status = 0; responseText = ''; onload?: () => void; onerror?: () => void; onabort?: () => void; withCredentials = false;
  open = vi.fn(); setRequestHeader(k: string, v: string) { this.headers[k] = v; }
  send(f: FormData) { this.form = f; FakeXhr.last = this; }
  finish() { this.status = FakeXhr.queue.shift() ?? FakeXhr.status; this.responseText = JSON.stringify(FakeXhr.body); this.onload?.(); }
  abort() { this.onabort?.(); }
  static headers: Record<string, string> = {};
  getResponseHeader(k: string) { return FakeXhr.headers[k] ?? null; }
}

beforeEach(() => { FakeXhr.last = undefined; FakeXhr.queue = []; vi.stubGlobal('XMLHttpRequest', FakeXhr); FakeXhr.status = 201; FakeXhr.headers = {}; FakeXhr.body = FILES[0]; setAccessToken('tok'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); setAccessToken(null); });

describe('validateFile / formatBytes', () => {
  it('checks size, empty and accepted types', () => {
    expect(validateFile({ name: 'a.pdf', size: 10, type: 'application/pdf' })).toBeNull();
    expect(validateFile({ name: 'a.pdf', size: 0, type: 'application/pdf' })).toMatch(/rỗng/);
    expect(validateFile({ name: 'a.pdf', size: 60 * 1024 * 1024, type: 'application/pdf' })).toMatch(/50 MB/);
    expect(validateFile({ name: 'a.exe', size: 5, type: 'application/x-msdownload' }, { accept: ['application/pdf', 'image/*', '.docx'] })).toMatch(/Định dạng/);
    expect(validateFile({ name: 'a.png', size: 5, type: 'image/png' }, { accept: ['image/*'] })).toBeNull();
    expect(validateFile({ name: 'B.DOCX', size: 5, type: '' }, { accept: ['.docx'] })).toBeNull();
    expect(formatBytes('1536')).toBe('1,5 KB');
    expect(formatBytes(500)).toBe('500 B');
  });
});

describe('FileUpload', () => {
  const pick = (f: File) => fireEvent.change(screen.getByTestId('file-input'), { target: { files: [f] } });

  it('sends multipart with the bearer token, shows progress, then reports the uploaded file', async () => {
    const onUploaded = vi.fn();
    wrap(<FileUpload {...T} module="documents" onUploaded={onUploaded} />);
    pick(new File(['x'], 'a.pdf', { type: 'application/pdf' }));
    await waitFor(() => expect(FakeXhr.last).toBeTruthy());
    expect(FakeXhr.last!.headers.Authorization).toBe('Bearer tok');
    expect(FakeXhr.last!.form?.get('entityType')).toBe('customer');
    expect(FakeXhr.last!.form?.get('entityId')).toBe('7');
    expect(FakeXhr.last!.form?.get('module')).toBe('documents');
    FakeXhr.last!.upload.onprogress?.({ lengthComputable: true, loaded: 25, total: 100 });
    await waitFor(() => expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('25'));
    FakeXhr.last!.finish();
    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith(FILES[0]));
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('rejects an invalid file client-side without any request', () => {
    wrap(<FileUpload {...T} module="documents" accept={['application/pdf']} />);
    pick(new File(['x'], 'a.exe', { type: 'application/x-msdownload' }));
    expect(screen.getByRole('alert').textContent).toMatch(/Định dạng/);
    expect(FakeXhr.last).toBeUndefined();
  });

  it('shows the server error message on failure', async () => {
    FakeXhr.status = 404; FakeXhr.body = { message: 'Không tìm thấy đối tượng để đính kèm' };
    wrap(<FileUpload {...T} module="documents" />);
    pick(new File(['x'], 'a.pdf', { type: 'application/pdf' }));
    await waitFor(() => expect(FakeXhr.last).toBeTruthy());
    FakeXhr.last!.finish();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Không tìm thấy đối tượng để đính kèm'));
  });
});

const refreshOk = { accessToken: 'tok2', user: {} };
const asFile = () => new File(['x'], 'a.pdf', { type: 'application/pdf' });

describe('transport session handling', () => {
  it('upload: 401 → refresh → retry succeeds with the new token', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(refreshOk)));
    FakeXhr.queue = [401, 201];
    const p = uploadFile(asFile(), { ...T, module: 'documents' });
    const first = FakeXhr.last!;
    first.finish();
    await vi.waitFor(() => expect(FakeXhr.last).not.toBe(first));
    expect(FakeXhr.last!.headers.Authorization).toBe('Bearer tok2');
    FakeXhr.last!.finish();
    await expect(p).resolves.toMatchObject({ id: '11' });
  });

  it('upload: 401 again after refresh → session cleared like api()', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(refreshOk)));
    const onSession = vi.fn();
    subscribeSession(onSession);
    FakeXhr.queue = [401, 401];
    FakeXhr.body = { message: 'Unauthorized' };
    const p = uploadFile(asFile(), { ...T, module: 'documents' });
    const first = FakeXhr.last!;
    first.finish();
    await vi.waitFor(() => expect(FakeXhr.last).not.toBe(first));
    FakeXhr.last!.finish();
    await expect(p).rejects.toMatchObject({ status: 401 });
    expect(getAccessToken()).toBeNull();
    expect(onSession).toHaveBeenLastCalledWith(null);
    subscribeSession(null);
  });

  it('upload: an aborted signal never starts a request, also not after a refresh', async () => {
    const ac = new AbortController();
    ac.abort();
    await expect(uploadFile(asFile(), { ...T, module: 'documents', signal: ac.signal })).rejects.toMatchObject({ message: 'Đã hủy tải lên' });
    expect(FakeXhr.last).toBeUndefined();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const f = vi.fn(async () => { await gate; return json(refreshOk); });
    vi.stubGlobal('fetch', f);
    FakeXhr.queue = [401];
    const ac2 = new AbortController();
    const p = uploadFile(asFile(), { ...T, module: 'documents', signal: ac2.signal });
    const first = FakeXhr.last!;
    first.finish(); // the 401 is delivered → refresh starts and stays pending
    await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(1));
    ac2.abort(); // abort while the refresh is pending
    release();
    await expect(p).rejects.toMatchObject({ message: 'Đã hủy tải lên' });
    expect(FakeXhr.last).toBe(first); // no second XHR
  });

  it('download: 401 → refresh → retry; second 401 clears the session', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL) => {
      calls.push(String(url));
      return String(url).includes('/download') ? json({}, 401) : json(refreshOk);
    }));
    const onSession = vi.fn();
    subscribeSession(onSession);
    await expect(downloadFile({ id: '11', originalName: 'a.pdf' })).rejects.toMatchObject({ status: 401 });
    expect(calls.filter((c) => c.includes('/download'))).toHaveLength(2);
    expect(getAccessToken()).toBeNull();
    expect(onSession).toHaveBeenLastCalledWith(null);
    subscribeSession(null);
  });
});

describe('AttachmentList', () => {
  it('is collapsed with a count, expands to name, size and date; empty state', async () => {
    const f = vi.fn<(url: RequestInfo | URL) => Promise<Response>>(async () => json({ items: FILES, total: 2 }));
    vi.stubGlobal('fetch', f);
    wrap(<AttachmentList {...T} />);
    const head = await screen.findByRole('button', { name: /Tệp đính kèm \(2\)/ });
    expect(head.getAttribute('aria-expanded')).toBe('false');
    expect(String(f.mock.calls[0][0])).toBe('/api/v1/files?entityType=customer&entityId=7');
    fireEvent.click(head);
    expect(screen.getByText('báo cáo.pdf')).toBeTruthy();
    expect(screen.getByText('1,5 KB · 20/01/2025')).toBeTruthy();
    cleanup();
    vi.stubGlobal('fetch', vi.fn(async () => json({ items: FILES, total: 5 })));
    wrap(<AttachmentList {...T} />);
    expect(await screen.findByRole('button', { name: /Tệp đính kèm \(5\)/ })).toBeTruthy(); // count = total, not items.length
    cleanup();
    vi.stubGlobal('fetch', vi.fn(async () => json({ items: [], total: 0 })));
    wrap(<AttachmentList {...T} defaultOpen />);
    expect(await screen.findByText('Chưa có tệp đính kèm')).toBeTruthy();
  });

  it('downloads through authenticated fetch → blob → object URL, never a raw link', async () => {
    const f = vi.fn<(url: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async (url) => String(url).includes("/download") ? new Response('PDFDATA', { status: 200 }) : json({ items: FILES, total: 2 }));
    vi.stubGlobal('fetch', f);
    const create = vi.fn(() => 'blob:abc');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const timer = vi.spyOn(globalThis, 'setTimeout');
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    wrap(<AttachmentList {...T} defaultOpen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tải xuống báo cáo.pdf' }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    const call = f.mock.calls.find((c) => String(c[0]).includes('/download'))!;
    expect(String(call[0])).toBe('/api/v1/files/11/download');
    expect((call[1] as RequestInit).headers).toEqual({ Authorization: 'Bearer tok' });
    expect(create).toHaveBeenCalledWith(expect.any(Blob));
    expect(document.querySelector('a[href*="/api/"]')).toBeNull();
    expect(revoke).not.toHaveBeenCalled(); // revoked later, not right after the click
    expect(timer.mock.calls.some((c) => c[1] === 30_000)).toBe(true);
  });

  it('shows an error when download fails; delete calls the API and refreshes', async () => {
    let items = FILES;
    const f = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).includes('/download')) return json({ message: 'x' }, 404);
      if (init?.method === 'DELETE') { items = FILES.slice(1); return new Response(null, { status: 204 }); }
      return json({ items, total: items.length });
    });
    vi.stubGlobal('fetch', f);
    wrap(<AttachmentList {...T} defaultOpen canDelete />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tải xuống anh.png' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Không tìm thấy tệp');
    fireEvent.click(screen.getByRole('button', { name: 'Xóa báo cáo.pdf' }));
    await waitFor(() => expect(screen.queryByText('báo cáo.pdf')).toBeNull());
    expect(f.mock.calls.some((c) => String(c[0]) === '/api/v1/files/11' && (c[1] as RequestInit).method === 'DELETE')).toBe(true);
  });
});

describe('trace id on failures', () => {
  const ID = 'trace-abc-123';
  it('AttachmentList shows a copyable trace id when the load fails, none without one', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ statusCode: 500, error: 'Internal', message: 'Lỗi', traceId: ID }, 500)));
    wrap(<AttachmentList {...T} defaultOpen />);
    expect(await screen.findByText(ID)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sao chép mã theo dõi' })).toBeTruthy();
    cleanup();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 500 })));
    wrap(<AttachmentList {...T} defaultOpen />);
    await screen.findByText('Không thể tải danh sách tệp');
    expect(document.querySelector('[data-trace-id]')).toBeNull();
  });
  const fail = async (ui: React.ReactElement) => {
    wrap(ui);
    fireEvent.change(screen.getByTestId('file-input'), { target: { files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })] } });
    await waitFor(() => expect(FakeXhr.last).toBeTruthy());
    FakeXhr.last!.finish();
    await screen.findByRole('alert');
  };
  it('FileUpload shows the trace id from the response body, else X-Request-Id, else the prop; none without', async () => {
    FakeXhr.status = 500; FakeXhr.body = { message: 'Lỗi', traceId: ID };
    await fail(<FileUpload {...T} module="documents" />);
    expect(screen.getByText(ID)).toBeTruthy();
    cleanup(); FakeXhr.last = undefined;
    FakeXhr.body = { message: 'Lỗi' }; FakeXhr.headers = { 'X-Request-Id': 'hdr-1' };
    await fail(<FileUpload {...T} module="documents" />);
    expect(screen.getByText('hdr-1')).toBeTruthy();
    cleanup(); FakeXhr.last = undefined; FakeXhr.headers = {};
    await fail(<FileUpload {...T} module="documents" errorTraceId="prop-1" />);
    expect(screen.getByText('prop-1')).toBeTruthy();
    cleanup(); FakeXhr.last = undefined;
    await fail(<FileUpload {...T} module="documents" />);
    expect(document.querySelector('[data-trace-id]')).toBeNull();
  });
  it('FileUpload never shows a trace id under a client-side validation error', () => {
    wrap(<FileUpload {...T} module="documents" errorTraceId={ID} />);
    fireEvent.change(screen.getByTestId('file-input'), { target: { files: [new File([], 'a.pdf', { type: 'application/pdf' })] } });
    expect(screen.getByRole('alert').textContent).toMatch(/rỗng/);
    expect(document.querySelector('[data-trace-id]')).toBeNull();
  });
});
