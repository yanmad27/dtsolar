import { tracedFetch } from '../../observability/outbound';

/** Error text contains neither upstream messages nor request/response bodies (may contain credentials). */
export class VendorError extends Error {
  constructor(message: string, readonly retryAfterSeconds = 300) { super(message); }
}
export type JsonRecord = Record<string, unknown>;
export const objectOf = (v: unknown): JsonRecord => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as JsonRecord : {};
export const rowsOf = (v: unknown): JsonRecord[] => Array.isArray(v) ? v.map(objectOf) : [];
export function numeric(v: unknown): number | null {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
export function externalId(v: unknown): string {
  if ((typeof v !== 'string' && typeof v !== 'number') || (typeof v === 'number' && !Number.isSafeInteger(v))) throw new VendorError('API trả mã định danh không hợp lệ hoặc vượt độ chính xác');
  return String(v);
}
export function epochIso(v: unknown): string {
  const n = numeric(v);
  if (n === null || n <= 0) throw new VendorError('API thiếu thời gian đo hợp lệ');
  const d = new Date(n < 100_000_000_000 ? n * 1000 : n);
  if (!Number.isFinite(d.getTime())) throw new VendorError('API trả thời gian đo không hợp lệ');
  return d.toISOString();
}
/** Known hosts are chosen by adapters, never supplied by a user. No redirects carrying secrets. */
async function vendorRequest(url: string, template: string, init: RequestInit): Promise<JsonRecord> {
  try {
    const response = await tracedFetch({ target: 'vendor', pathTemplate: template }, url, { ...init, redirect: 'error', signal: AbortSignal.timeout(20_000) });
    if (!response.ok) {
      const retry = Number(response.headers.get('retry-after'));
      throw new VendorError(response.status === 429 ? 'API hãng giới hạn tần suất, sẽ thử lại sau' : `API hãng trả HTTP ${response.status}`, Number.isFinite(retry) && retry > 0 ? Math.min(retry, 86400) : 300);
    }
    const text = await response.text();
    if (text.length > 4_000_000) throw new VendorError('Phản hồi API quá lớn');
    const data = objectOf(JSON.parse(text));
    if (!Object.keys(data).length) throw new VendorError('Phản hồi API không hợp lệ');
    return data;
  } catch (e) {
    if (e instanceof VendorError) throw e;
    throw new VendorError('Không đọc được API hãng; kiểm tra kết nối và quyền truy cập');
  }
}
/** `template` must be a static literal path (e.g. '/openapi/auth/oauth/token'); never build it from ids, URLs or user data. */
export const vendorPost = (url: string, template: string, body: string, headers: Record<string, string> = {}): Promise<JsonRecord> =>
  vendorRequest(url, template, { method: 'POST', body, headers: { 'Content-Type': 'application/json', ...headers } });
/** `template` must be a static literal path (e.g. '/openapi/auth/oauth/token'); never build it from ids, URLs or user data. */
/** application/x-www-form-urlencoded POST (OAuth token endpoints). */
export const vendorForm = (url: string, template: string, form: Record<string, string>, headers: Record<string, string> = {}): Promise<JsonRecord> =>
  vendorRequest(url, template, { method: 'POST', body: new URLSearchParams(form).toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers } });
/** `template` must be a static literal path (e.g. '/openapi/auth/oauth/token'); never build it from ids, URLs or user data. */
/** GET with a query string; the query never carries secrets (credentials go in headers). */
export const vendorGet = (url: string, template: string, query: Record<string, string>, headers: Record<string, string> = {}): Promise<JsonRecord> =>
  vendorRequest(`${url}?${new URLSearchParams(query).toString()}`, template, { method: 'GET', headers });
