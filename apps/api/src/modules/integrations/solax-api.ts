import { Logger } from '@nestjs/common';
import type { DeviceStatus, VendorReadingInput } from '@dt/shared';
import type { AppTokenSource } from './solax-app-token.cache';
import { epochIso, externalId, numeric, objectOf, rowsOf, VendorError, vendorForm, vendorGet, type JsonRecord } from './vendor-http';

/** SolaX Cloud data centres. Own-property lookup only. */
export const SOLAX_HOSTS: Record<string, string> = { eu: 'https://openapi-eu.solaxcloud.com', cn: 'https://openapi-cn.solaxcloud.com', in: 'https://openapi-in.solaxcloud.com' };
export const SOLAX_PLANT_ID = /^[1-9]\d{0,29}$/;
const log = new Logger('SolaxAdapter');
const DAY = 86_400_000;
const AUTH_FAILURE = new Set([10400, 10402]);
/** Definitive refresh rejections (authentication failures); transient codes (11500, 10405, 10406) and network errors never set the marker. */
const REFRESH_REJECTED = new Set([10400, 10401, 10402]);
type Credentials = Record<string, string>;
export type PersistCredentials = (patch: Record<string, string>) => Promise<void>;
export interface SolaxOptions { pauseMs?: number; now?: () => number; /** Shared per-app token store; absent or unavailable = per-connection token in the sealed credentials. */ tokens?: AppTokenSource }

export function solaxHost(config: Record<string, string> | null | undefined): string {
  const region = config?.region?.trim() || 'eu';
  if (!Object.hasOwn(SOLAX_HOSTS, region)) throw new VendorError('Máy chủ SolaX phải là eu, cn hoặc in');
  return SOLAX_HOSTS[region];
}
export function solaxBusinessType(config: Record<string, string> | null | undefined): '1' | '4' {
  const v = config?.businessType?.trim() || '1';
  if (v !== '1' && v !== '4') throw new VendorError('businessType SolaX phải là 1 (hộ gia đình) hoặc 4 (C&I)');
  return v;
}

/** Fixed Vietnamese messages per documented business code; upstream messages are never echoed. */
function businessError(code: number): VendorError {
  if (code === 10406 || code === 11500) return new VendorError('SolaX giới hạn tần suất hoặc đang bận, sẽ thử lại sau', 120);
  if (code === 10405) return new VendorError('SolaX báo đã dùng hết lượt gọi API', 3600);
  if (code === 10403) return new VendorError('Ứng dụng SolaX chưa được cấp quyền API cần thiết (API_Info_V2, API_Telemetry_V2)');
  if ([10500, 10505, 10506].includes(code)) return new VendorError('Chủ trạm chưa ủy quyền thiết bị/trạm này cho ứng dụng SolaX');
  if (AUTH_FAILURE.has(code)) return new VendorError('SolaX từ chối token; kiểm tra Client ID/Secret');
  return new VendorError('SolaX từ chối yêu cầu; kiểm tra mã trạm, businessType và quyền');
}

function tokenResult(res: JsonRecord): { accessToken: string; refreshToken?: string; expiresAt: string } {
  const r = objectOf(res.result); const ttl = Number(r.expires_in);
  if (Number(res.code) !== 0 || typeof r.access_token !== 'string' || !r.access_token || r.access_token.length > 2048 || !Number.isFinite(ttl) || ttl <= 0) throw new VendorError('SolaX từ chối cấp token; kiểm tra Client ID/Secret');
  const refresh = typeof r.refresh_token === 'string' && r.refresh_token && r.refresh_token.length <= 2048 ? r.refresh_token : undefined;
  return { accessToken: r.access_token, refreshToken: refresh, expiresAt: new Date(Date.now() + ttl * 1000).toISOString() };
}

/** SolaX status codes (Appendix 6, inverter; 136-139 = Normal(Gen)/Normal(BAT-E)/Normal(BAT-H)/EPS(BAT-H)). Faults warn; unknown codes warn too; operating/standby modes are online. */
export function solaxStatus(code: unknown, onlineStatus: unknown): DeviceStatus {
  if (numeric(onlineStatus) === 0) return 'offline';
  const n = numeric(code);
  if (n === null) return 'warning';
  if ([103, 104].includes(n)) return 'warning';
  if (n === 102 || (n >= 100 && n <= 114) || (n >= 130 && n <= 139)) return 'online';
  log.warn(`unknown SolaX deviceStatus code ${n}`);
  return 'warning';
}

/** Signed vendor power (negative = charging) is clamped to >= 0: readings are production only and ReadingDto rejects negatives. */
const kw = (v: unknown, bt: '1' | '4'): number | null => { const n = numeric(v); return n === null ? null : Math.max(0, bt === '1' ? n / 1000 : n); };
const kwh = (v: unknown): number | null => { const n = numeric(v); return n === null || n < 0 ? null : n; };

export async function solaxPull(plantId: string, config: Record<string, string>, credentials: Credentials, persist: PersistCredentials, opts: SolaxOptions = {}): Promise<VendorReadingInput[]> {
  const now = opts.now ?? Date.now;
  const host = solaxHost(config); const bt = solaxBusinessType(config);
  if (!SOLAX_PLANT_ID.test(plantId)) throw new VendorError('Mã trạm SolaX phải là chuỗi số (tối đa 30 chữ số)');
  if (!credentials.clientId || !credentials.clientSecret) throw new VendorError('Kết nối SolaX thiếu Client ID hoặc Client Secret');
  const deadline = now() + 85_000;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const creds = { ...credentials };
  const save = async (patch: Record<string, string>) => { Object.assign(creds, patch); await persist(patch); };

  // OAuth relationship upkeep: refresh a user token that is expired or within 2 h of expiry. A refresh that fails never fails the
  // snapshot; one that SolaX rejects leaves a fixed marker so a permanently failing refresh is not retried on every sync.
  if (creds.refreshToken && !creds.refreshFailed) {
    const exp = Date.parse(creds.accessTokenExpiresAt ?? '');
    if (!Number.isFinite(exp) || exp - now() < 2 * 3_600_000) {
      let t: ReturnType<typeof tokenResult> | undefined;
      try {
        const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
        const res = await vendorForm(`${host}/openapi/auth/oauth/token`, '/openapi/auth/oauth/token', { grant_type: 'refresh_token', refresh_token: creds.refreshToken }, { Authorization: `basic ${basic}` });
        try { t = tokenResult(res); } catch {
          if (REFRESH_REJECTED.has(Number(res.code))) { log.warn('SolaX OAuth refresh rejected; marked for re-authorization'); await save({ refreshFailed: '1' }).catch(() => undefined); }
          else log.warn('SolaX OAuth token refresh failed; snapshot continues');
        }
      } catch { log.warn('SolaX OAuth token refresh failed; snapshot continues'); }
      if (t) {
        // Accepted by SolaX: the old refresh token may already be rotated, so a lost save must be visible, not silent.
        try { await save({ accessToken: t.accessToken, accessTokenExpiresAt: t.expiresAt, ...(t.refreshToken ? { refreshToken: t.refreshToken } : {}) }); }
        catch { log.error('SolaX OAuth refresh accepted but credentials could not be saved'); throw new VendorError('SolaX đã làm mới token nhưng không lưu được; cần ủy quyền lại SolaX'); }
      }
    }
  }

  // A token minted for the shared cache whose Redis write then failed is still the live one: the fallback persists it instead of minting (and invalidating) again.
  let unsaved: ReturnType<typeof tokenResult> | undefined;
  const mintRaw = async (): Promise<ReturnType<typeof tokenResult>> => {
    const t = tokenResult(await vendorForm(`${host}/openapi/auth/oauth/token`, '/openapi/auth/oauth/token', { client_id: creds.clientId, client_secret: creds.clientSecret, grant_type: 'client_credentials' }));
    unsaved = t; return t;
  };
  // Per-connection fallback (no shared store, or Redis down): cache the token in this connection's sealed credentials.
  const mintLocal = async (): Promise<string> => {
    const t = unsaved ?? await mintRaw(); unsaved = undefined;
    await save({ appAccessToken: t.accessToken, appAccessTokenExpiresAt: t.expiresAt });
    return t.accessToken;
  };
  // Shared mode never reads or writes the per-connection appAccessToken fields: a stale copy could be a token SolaX already invalidated.
  const tokens = opts.tokens;
  const cachedExp = Date.parse(creds.appAccessTokenExpiresAt ?? '');
  const local = () => !unsaved && creds.appAccessToken && Number.isFinite(cachedExp) && cachedExp - now() > DAY ? creds.appAccessToken : mintLocal();
  const viaShared = async (fn: (() => Promise<string | undefined>) | undefined): Promise<string | undefined> => { unsaved = undefined; const r = fn && await fn(); if (r) unsaved = undefined; return r; };
  let token = (await viaShared(tokens && (() => tokens.obtain(mintRaw, now)))) || await local();

  const call = async (path: string, query: Record<string, string>): Promise<JsonRecord> => {
    for (let attempt = 0; ; attempt++) {
      if (now() > deadline) throw new VendorError('Đồng bộ vượt thời gian cho phép; cần chia nhỏ trạm');
      if (opts.pauseMs !== 0) await sleep(opts.pauseMs ?? 700);
      const res = await vendorGet(`${host}${path}`, path, query, { Authorization: `bearer ${token}` });
      const code = Number(res.code);
      if (code === 10000) return res;
      if (AUTH_FAILURE.has(code) && attempt === 0) { const failed = token; token = (await viaShared(tokens && (() => tokens.replace(failed, mintRaw, now)))) || await mintLocal(); continue; } // re-mint once (CAS when shared), retry once
      throw businessError(code);
    }
  };

  const devices: JsonRecord[] = [];
  for (let page = 1; page <= 20; page++) {
    const result = objectOf((await call('/openapi/v2/device/page_device_info', { plantId: plantId, deviceType: '1', businessType: bt, pageNo: String(page) })).result);
    const records = result.records === null || result.records === undefined ? [] : rowsOf(result.records);
    for (const d of records) if (externalId(d.plantId) !== plantId) throw new VendorError('SolaX trả thiết bị ngoài trạm được chọn');
    devices.push(...records);
    const pages = numeric(result.pages);
    if (pages === null) throw new VendorError('Cấu trúc dữ liệu API khác tài liệu; cần kiểm tra adapter');
    if (page >= pages) break;
    if (page === 20) throw new VendorError('Trạm vượt giới hạn discovery 200 thiết bị');
  }
  if (!devices.length) throw new VendorError('Trạm SolaX chưa có inverter nào được ủy quyền cho ứng dụng');
  const meta = new Map(devices.map((d) => [externalId(d.deviceSn), d]));

  const out: VendorReadingInput[] = [];
  const serials = [...meta.keys()];
  for (let offset = 0; offset < serials.length; offset += 10) {
    const batch = serials.slice(offset, offset + 10);
    const res = await call('/openapi/v2/device/realtime_data', { snList: batch.join(','), deviceType: '1', businessType: bt });
    if (!Array.isArray(res.result)) throw new VendorError('Cấu trúc dữ liệu API khác tài liệu; cần kiểm tra adapter');
    for (const d of rowsOf(res.result)) {
      const sn = externalId(d.deviceSn);
      if (!batch.includes(sn)) throw new VendorError('SolaX trả thiết bị ngoài danh sách yêu cầu');
      if (typeof d.dataTime !== 'string' || !d.dataTime) continue; // never invent a timestamp
      const at = Date.parse(d.dataTime);
      if (!Number.isFinite(at)) continue;
      const phases = ['acPower1', 'acPower2', 'acPower3'].map((k) => numeric(d[k])).filter((n): n is number => n !== null);
      const raw = phases.length ? phases.reduce((a, b) => a + b, 0) : numeric(d.totalActivePower);
      const info = meta.get(sn)!;
      const status = solaxStatus(d.deviceStatus, info.onlineStatus);
      out.push({ serial: sn, model: typeof info.deviceModelName === 'string' && info.deviceModelName ? info.deviceModelName : undefined, recordedAt: epochIso(at),
        status, powerKw: status === 'offline' ? null : kw(raw, bt),
        energyTodayKwh: kwh(d.dailyYield ?? d.dailyACOutput), energyTotalKwh: kwh(d.totalYield ?? d.totalACOutput), temperatureC: numeric(d.inverterTemperature) });
    }
  }
  if (!out.length) throw new VendorError('SolaX chưa trả dữ liệu đo hợp lệ cho inverter nào');
  return out;
}
