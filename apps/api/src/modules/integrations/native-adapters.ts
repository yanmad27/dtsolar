import { createHash, createHmac } from 'node:crypto';
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { APP_ENV } from '../../config/config.module';
import type { AppEnv } from '../../config/env';
import type { VendorReadingInput } from '@dt/shared';
import type { VendorConnection } from '../../database/entities/vendor-connection.entity';
import { SolaxAppTokenCache } from './solax-app-token.cache';
import { solaxPull, type PersistCredentials } from './solax-api';
import { epochIso, externalId, numeric, objectOf, rowsOf, VendorError, vendorPost, type JsonRecord } from './vendor-http';

type Credentials = Record<string, string>;
const pause = () => new Promise((resolve) => setTimeout(resolve, 1100));
const requiredArray = (v: unknown): JsonRecord[] => {
  if (!Array.isArray(v)) throw new VendorError('Cấu trúc dữ liệu API khác tài liệu; cần kiểm tra adapter');
  return rowsOf(v);
};
function power(value: unknown, unit: unknown): number | null {
  const n = numeric(value);
  if (n === null) return null;
  const u = String(unit).toLowerCase();
  return u === 'w' ? n / 1000 : u === 'kw' ? n : u === 'mw' ? n * 1000 : null;
}
function energy(value: unknown, unit: unknown): number | null {
  const n = numeric(value);
  if (n === null || n < 0) return null;
  const u = String(unit).toLowerCase();
  return u === 'wh' ? n / 1000 : u === 'kwh' ? n : u === 'mwh' ? n * 1000 : null;
}

/** Native pull starts with latest snapshots. No invented history or inferred measurement keys. */
@Injectable()
export class NativeAdapters implements OnModuleDestroy {
  private readonly appTokens: SolaxAppTokenCache;
  constructor(@Inject(APP_ENV) env: AppEnv) { this.appTokens = new SolaxAppTokenCache(env); }
  async onModuleDestroy(): Promise<void> { await this.appTokens.close(); }

  /** `persist` re-seals credential changes (cached tokens) under the caller's sync lease. */
  async pull(c: VendorConnection, credentials: Credentials, persist: PersistCredentials = async () => undefined): Promise<VendorReadingInput[]> {
    if (c.vendor === 'deye') return this.deye(c, credentials);
    if (c.vendor === 'solis') return this.solis(c, credentials);
    if (c.vendor === 'solax') return solaxPull(c.externalPlantId, c.config, credentials, persist, { tokens: this.appTokens.source(credentials.clientId ?? '', credentials.clientSecret ?? '', c.config?.region?.trim() || 'eu') });
    throw new VendorError('Hãng này chưa có adapter trực tiếp; dùng bridge chuẩn hóa');
  }

  private async deye(c: VendorConnection, credentials: Credentials): Promise<VendorReadingInput[]> {
    const deadline = Date.now() + 85_000;
    const base = c.config.region === 'us' ? 'https://us1-developer.deyecloud.com/v1.0' : 'https://eu1-developer.deyecloud.com/v1.0';
    const token = await vendorPost(`${base}/account/token?appId=${encodeURIComponent(credentials.appId)}`, '/account/token', JSON.stringify({
      appSecret: credentials.appSecret, email: credentials.email,
      password: createHash('sha256').update(credentials.password).digest('hex'),
      ...(credentials.companyId ? { companyId: credentials.companyId } : {}),
    }));
    if (token.success !== true || typeof token.accessToken !== 'string') throw new VendorError('Deye từ chối xác thực; kiểm tra app, tài khoản và company');
    const call = async (path: string, data: unknown) => {
      if (Date.now() > deadline) throw new VendorError('Đồng bộ vượt thời gian cho phép; cần chia nhỏ trạm');
      await pause();
      const r = await vendorPost(`${base}${path}`, path, JSON.stringify(data), { Authorization: `bearer ${token.accessToken}` });
      if (r.success !== true) throw new VendorError('Deye từ chối yêu cầu; kiểm tra quyền trạm và quota');
      return r;
    };
    const station = Number(c.externalPlantId);
    if (!Number.isSafeInteger(station) || station < 1) throw new VendorError('Deye station ID phải là số nguyên trong phạm vi an toàn');
    const stationDetail = await call('/station/detail', { stationId: station });
    const zone = objectOf(stationDetail.station).regionTimezone;
    if (c.config.dayEnergyKey && !['Asia/Ho_Chi_Minh', 'Asia/Bangkok'].includes(String(zone))) throw new VendorError('Sản lượng ngày Deye cần xác minh timezone trạm UTC+7; bỏ dayEnergyKey để chỉ lấy công suất');
    const devices: JsonRecord[] = [];
    for (let page = 1; page <= 20; page++) {
      const r = await call('/station/device', { page, size: 100, stationIds: [station] });
      const batch = requiredArray(r.deviceListItems);
      devices.push(...batch.filter((d) => externalId(d.stationId) === c.externalPlantId && ['INVERTER', 'MICRO_INVERTER'].includes(String(d.deviceType))));
      if (batch.length < 100) break;
      if (page === 20) throw new VendorError('Trạm vượt giới hạn discovery 2.000 thiết bị');
    }
    const out: VendorReadingInput[] = [];
    for (let offset = 0; offset < devices.length; offset += 10) {
      const serials = devices.slice(offset, offset + 10).map((d) => externalId(d.deviceSn));
      const r = await call('/device/latest', { deviceList: serials });
      const latest = requiredArray(r.deviceDataList);
      const returned = new Set(latest.map((d) => String(d.deviceSn)));
      if (returned.size !== serials.length || serials.some((s) => !returned.has(s))) throw new VendorError('Deye chưa trả đủ snapshot của thiết bị trong trạm');
      for (const d of latest) {
        if (![1, 2, 3].includes(numeric(d.deviceState) ?? -1)) throw new VendorError('Deye trả trạng thái thiết bị chưa được hỗ trợ');
        if (!serials.includes(String(d.deviceSn))) throw new VendorError('Deye trả thiết bị ngoài trạm được chọn');
        const points = requiredArray(d.dataList);
        const metric = (key: string) => points.find((p) => p.key === c.config[key]);
        const p = metric('powerKey'); const day = metric('dayEnergyKey'); const total = metric('totalEnergyKey'); const temp = metric('temperatureKey');
        const kw = power(p?.value, p?.unit);
        if (numeric(d.deviceState) !== 3 && kw === null) throw new VendorError('Không tìm thấy measurement công suất hoặc đơn vị W/kW/MW; kiểm tra powerKey');
        out.push({ serial: externalId(d.deviceSn), recordedAt: epochIso(d.collectionTime), status: numeric(d.deviceState) === 3 ? 'offline' : numeric(d.deviceState) === 2 ? 'warning' : 'online',
          powerKw: kw, energyTodayKwh: energy(day?.value, day?.unit), energyTotalKwh: energy(total?.value, total?.unit),
          temperatureC: temp && ['°c', 'c', '℃'].includes(String(temp.unit).toLowerCase()) ? numeric(temp.value) : null });
      }
    }
    if (!out.length) throw new VendorError('Trạm Deye chưa có dữ liệu inverter đọc được');
    return out;
  }

  private async solis(c: VendorConnection, credentials: Credentials): Promise<VendorReadingInput[]> {
    const deadline = Date.now() + 85_000;
    const stationId = Number(c.externalPlantId);
    if (!Number.isSafeInteger(stationId) || stationId < 1) throw new VendorError('Solis station ID vượt phạm vi an toàn');
    const call = async (path: string, data: unknown): Promise<JsonRecord> => {
      if (Date.now() > deadline) throw new VendorError('Đồng bộ vượt thời gian cho phép; cần chia nhỏ trạm');
      await pause();
      const body = JSON.stringify(data);
      const md5 = createHash('md5').update(body).digest('base64'); const date = new Date().toUTCString();
      const type = 'application/json;charset=UTF-8';
      const sign = createHmac('sha1', credentials.keySecret).update(['POST', md5, type, date, path].join('\n')).digest('base64');
      const r = await vendorPost(`https://www.soliscloud.com:13333${path}`, path, body, { 'Content-Type': type, 'Content-MD5': md5, Date: date, Authorization: `API ${credentials.keyId}:${sign}` });
      if (r.success !== true || String(r.code) !== '0') throw new VendorError('Solis từ chối yêu cầu; kiểm tra key, quyền trạm, chữ ký và quota');
      return objectOf(r.data);
    };
    // Verify the selected plant and UTC+7 before treating eToday as a Vietnam-day counter.
    const detail = await call('/v1/api/stationDetail', { id: stationId });
    if (externalId(detail.id) !== c.externalPlantId) throw new VendorError('Solis không trả đúng trạm được chọn');
    if (detail.timeZoneStandardId !== 'Asia/Ho_Chi_Minh' && detail.timeZoneStandardId !== 'Asia/Bangkok') throw new VendorError('Trạm Solis cần timezone UTC+7 (Asia/Ho_Chi_Minh hoặc Asia/Bangkok)');
    const out: VendorReadingInput[] = [];
    let cursor: string | undefined;
    for (let page = 1; page <= 20; page++) {
      const data = await call('/v1/api/inverterList', { stationId, pageSize: 100, ...(cursor ? { minId: cursor } : {}) });
      const batch = requiredArray(objectOf(data.page).records);
      for (const d of batch) {
        if (![1, 2, 3].includes(numeric(d.state) ?? -1)) throw new VendorError('Solis trả trạng thái thiết bị chưa được hỗ trợ');
        if (externalId(d.stationId) !== c.externalPlantId) throw new VendorError('Solis trả thiết bị ngoài trạm được chọn');
        const kw = power(d.pac, d.pacStr);
        if (numeric(d.state) !== 2 && kw === null) throw new VendorError('Solis thiếu công suất hoặc đơn vị không được hỗ trợ');
        out.push({ serial: externalId(d.sn), model: typeof d.productModel === 'string' ? d.productModel : undefined, recordedAt: epochIso(d.dataTimestamp),
          status: numeric(d.state) === 2 ? 'offline' : numeric(d.state) === 3 ? 'warning' : 'online', powerKw: kw,
          energyTodayKwh: energy(d.etoday, d.etodayStr), energyTotalKwh: energy(d.etotal, d.etotalStr) });
      }
      if (batch.length < 100) break;
      const last = externalId(batch[batch.length - 1].id);
      if (!/^\d+$/.test(last)) throw new VendorError('Cursor Solis không hợp lệ');
      const next = (BigInt(last) + 1n).toString();
      if (cursor && BigInt(next) <= BigInt(cursor)) throw new VendorError('Cursor Solis không tiến lên');
      cursor = next;
      if (page === 20) throw new VendorError('Trạm vượt giới hạn discovery 2.000 thiết bị');
    }
    if (!out.length) throw new VendorError('Trạm Solis chưa có dữ liệu inverter đọc được');
    return out;
  }
}
