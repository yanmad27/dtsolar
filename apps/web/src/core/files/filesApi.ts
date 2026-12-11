import { FILE_MAX_BYTES, type FileDto } from '@dt/shared';
import { HttpError, api, getAccessToken, withSession } from '@/lib/api/client';


const BASE = '/api/v1/files';

export const DEFAULT_MAX_BYTES = FILE_MAX_BYTES;
/** Trace id carried by an error (`HttpError.traceId`), duck-typed: core may not import `@/lib/api/errors` (core-boundary lint). */
export function traceIdFrom(err: unknown): string | undefined {
  const id = (err as { traceId?: unknown } | null)?.traceId;
  return typeof id === 'string' && id ? id : undefined;
}
export interface FileTarget { entityType: string; entityId: string }
export interface UploadOptions extends FileTarget { module: string; onProgress?: (percent: number) => void; signal?: AbortSignal }

/** Client-side check mirroring the server limits; returns a Vietnamese message or null. `accept` = MIME types / `.ext` list. */
export function validateFile(file: Pick<File, 'name' | 'size' | 'type'>, opts: { accept?: string[]; maxBytes?: number } = {}): string | null {
  const max = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  if (file.size <= 0) return 'Tệp rỗng';
  if (file.size > max) return `Tệp vượt quá dung lượng tối đa ${formatBytes(max)}`;
  if (opts.accept?.length) {
    const name = file.name.toLowerCase();
    const ok = opts.accept.some((a) => {
      const t = a.trim().toLowerCase();
      if (t.startsWith('.')) return name.endsWith(t);
      if (t.endsWith('/*')) return file.type.toLowerCase().startsWith(t.slice(0, -1));
      return file.type.toLowerCase() === t;
    });
    if (!ok) return 'Định dạng tệp không được hỗ trợ';
  }
  return null;
}

/** Human size with vi-VN decimals: 1,5 MB. Accepts the API's decimal-string sizes. */
export function formatBytes(bytes: number | string): string {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let v = n, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${i === 0 ? v : v.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} ${units[i]}`;
}

export interface FileList { items: FileDto[]; total: number }
export const listFiles = (t: FileTarget) =>
  api<FileList>(`/files?entityType=${encodeURIComponent(t.entityType)}&entityId=${encodeURIComponent(t.entityId)}`);

export const deleteFile = (id: string) => api<void>(`/files/${encodeURIComponent(id)}`, { method: 'DELETE' });

const aborted = () => new HttpError(0, 'Đã hủy tải lên');
interface XhrResult { status: number; header?: string; body: { message?: string | string[]; traceId?: string } & Partial<FileDto> }

/** multipart upload with progress (fetch has no upload progress, so XHR); shares the transport's 401 refresh/terminal handling. */
export async function uploadFile(file: File, o: UploadOptions): Promise<FileDto> {
  const res = await withSession(() => {
    if (o.signal?.aborted) return Promise.reject(aborted());
    return xhrUpload(file, o);
  }, (r) => r.status);
  if (res.status >= 200 && res.status < 300) return res.body as FileDto;
  const m = res.body.message;
  const tid = typeof res.body.traceId === 'string' && res.body.traceId ? res.body.traceId : res.header;
  throw new HttpError(res.status, Array.isArray(m) ? m.join(', ') : (m ?? 'Tải tệp lên thất bại'), undefined, tid);
}

function xhrUpload(file: File, o: UploadOptions): Promise<XhrResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const onAbort = () => xhr.abort();
    const settle = () => o.signal?.removeEventListener('abort', onAbort);
    xhr.open('POST', BASE);
    const token = getAccessToken();
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (ev) => { if (ev.lengthComputable) o.onProgress?.(Math.round((ev.loaded / ev.total) * 100)); };
    xhr.onload = () => {
      settle();
      let body: XhrResult['body'] = {};
      try { body = JSON.parse(xhr.responseText); } catch { /* non-JSON error */ }
      if (xhr.status >= 200 && xhr.status < 300) o.onProgress?.(100);
      resolve({ status: xhr.status, body, header: xhr.getResponseHeader?.('X-Request-Id') ?? undefined });
    };
    xhr.onerror = () => { settle(); reject(new HttpError(0, 'Lỗi kết nối, không thể tải tệp lên')); };
    xhr.onabort = () => { settle(); reject(aborted()); };
    o.signal?.addEventListener('abort', onAbort);
    const form = new FormData();
    form.append('module', o.module);
    form.append('entityType', o.entityType);
    form.append('entityId', o.entityId);
    form.append('file', file, file.name);
    xhr.send(form);
  });
}

/** Object URLs stay valid this long after the click so the browser can finish reading the blob. */
export const REVOKE_DELAY_MS = 30_000;

/** Authenticated fetch → blob → temporary object URL → click → revoke later. Never exposes a raw API link. */
export async function downloadFile(file: Pick<FileDto, 'id' | 'originalName'>): Promise<void> {
  const res = await withSession(() => fetch(`${BASE}/${encodeURIComponent(file.id)}/download`, {
    headers: getAccessToken() ? { Authorization: `Bearer ${getAccessToken()}` } : {}, credentials: 'include',
  }), (r) => r.status);
  if (!res.ok) throw new HttpError(res.status, res.status === 404 ? 'Không tìm thấy tệp' : 'Không thể tải tệp xuống');
  const url = URL.createObjectURL(await res.blob());
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = file.originalName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
  }
}
