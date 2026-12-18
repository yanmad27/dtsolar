import { randomUUID } from 'node:crypto';
import { HttpException, Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { IntegrationDto, IntegrationInput, IntegrationSyncResult, VendorReadingInput } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { appError, isDupKey } from '../../core/errors';
import { isDecimalId } from '../../core/validators';
import { lockOwned } from '../../database/lock-owned';
import { Organization } from '../../database/entities/organization.entity';
import { Site } from '../../database/entities/site.entity';
import { Device } from '../../database/entities/device.entity';
import { VendorConnection } from '../../database/entities/vendor-connection.entity';
import { VendorReading } from '../../database/entities/vendor-reading.entity';
import { INTEGRATION_BRANDS } from './brands';
import { DEMO_CAP_MESSAGE, DEMO_LOCK_MESSAGE, DEMO_NATIVE_ONLY_MESSAGE, isFlaggedDemoOrg } from './demo-allowance';
import { CredentialVault } from './credential-vault';
import { NativeAdapters } from './native-adapters';
import { ReadingDto } from './integrations.dto';
import { VendorError } from './vendor-http';
import { leaseGuardedPersist } from './lease-persist';
import { SOLAX_PLANT_ID, solaxBusinessType, solaxHost } from './solax-api';

const POLL_MS = 5 * 60_000;
const METRICS = ['powerKw', 'energyTodayKwh', 'energyTotalKwh', 'voltageV', 'currentA', 'temperatureC', 'batterySocPercent', 'batteryPowerKw', 'gridPowerKw', 'loadPowerKw'] as const;
const iso = (v: Date | null) => v ? new Date(v).toISOString() : null;

export { DEMO_CAP_MESSAGE, DEMO_LOCK_MESSAGE };

@Injectable()
export class IntegrationsService {
  constructor(private readonly ds: DataSource, private readonly vault: CredentialVault, private readonly adapters: NativeAdapters) {}

  async list(u: AuthUser): Promise<IntegrationDto[]> {
    const org = await this.ds.getRepository(Organization).findOneBy({ id: u.organizationId });
    const locked = !!org?.isDemo && !!org.allowRealConnections;
    const rows = await this.ds.getRepository(VendorConnection).createQueryBuilder('c').addSelect('c.encryptedCredentials').where('c.organization_id = :org', { org: u.organizationId }).orderBy('c.id', 'DESC').take(200).getMany();
    const sites = rows.length ? await this.ds.getRepository(Site).find({ where: { organizationId: u.organizationId, id: In(rows.map((r) => r.siteId)) } }) : [];
    return rows.filter((c) => sites.some((s) => s.id === c.siteId)).map((c) => ({
      id: c.id, siteId: c.siteId, siteName: sites.find((s) => s.id === c.siteId)!.name, vendor: c.vendor, mode: c.mode,
      externalPlantId: c.externalPlantId, config: c.config, hasCredentials: !!c.encryptedCredentials, enabled: c.enabled, status: c.status, statusMessage: c.statusMessage,
      lastAttemptAt: iso(c.lastAttemptAt), lastSuccessAt: iso(c.lastSuccessAt), lastSampleAt: iso(c.lastSampleAt), locked, stale: !c.lastSampleAt || Date.now() - new Date(c.lastSampleAt).getTime() > 20 * 60_000,
    }));
  }

  private fields(values: Record<string, string>, fields: { key: string; required: boolean }[]): void {
    if (!values || Array.isArray(values) || Object.keys(values).length > 20) throw appError('VALIDATION', 'Cấu hình kết nối không hợp lệ');
    for (const [key, value] of Object.entries(values)) {
      if (!fields.some((f) => f.key === key) || typeof value !== 'string' || value.length > 2048 || [...value].some((ch) => ch.charCodeAt(0) < 32)) throw appError('VALIDATION', 'Trường cấu hình kết nối không hợp lệ');
    }
    if (fields.some((f) => f.required && !values[f.key]?.trim())) throw appError('VALIDATION', 'Thiếu thông tin cấu hình hoặc xác thực bắt buộc');
  }

  /** Vendor-specific plant id and config rules for native connections. Deye/Solis keep the positive-integer rule. */
  private nativeRules(vendor: string, externalPlantId: string, config: Record<string, string>): void {
    if (vendor === 'solax') {
      if (!SOLAX_PLANT_ID.test(externalPlantId)) throw appError('VALIDATION', 'Mã trạm SolaX phải là chuỗi số (tối đa 30 chữ số)');
      try { solaxHost(config); solaxBusinessType(config); } catch (e) { throw appError('VALIDATION', e instanceof VendorError ? e.message : 'Cấu hình SolaX không hợp lệ'); }
    } else if (!/^[1-9]\d*$/.test(externalPlantId)) throw appError('VALIDATION', 'Mã trạm trực tiếp phải là số nguyên dương');
  }

  async create(u: AuthUser, dto: IntegrationInput): Promise<{ id: string }> {
    const brand = INTEGRATION_BRANDS.find((b) => b.vendor === dto.vendor);
    if (!brand || (dto.mode === 'native' && !brand.native)) throw appError('VALIDATION', 'Hãng này chưa có adapter trực tiếp; chọn bridge');
    this.fields(dto.config, dto.mode === 'native' ? brand.configFields : []);
    this.fields(dto.credentials, dto.mode === 'native' ? brand.credentialFields : []);
    if (dto.mode === 'native' && dto.vendor === 'deye' && !['eu', 'us'].includes(dto.config.region)) throw appError('VALIDATION', 'Máy chủ Deye phải là eu hoặc us');
    if (dto.mode === 'native') this.nativeRules(dto.vendor, dto.externalPlantId, dto.config);
    // Flag read without a lock first; only a flagged demo org then takes the org row lock, BEFORE the site lock (same order as demo-reset: organizations, then sites).
    const org = await this.ds.getRepository(Organization).findOneBy({ id: u.organizationId });
    const flagged = !!org && org.isDemo && org.allowRealConnections;
    return this.ds.transaction(async (m) => {
      if (flagged) await m.getRepository(Organization).createQueryBuilder('o').setLock('pessimistic_write').where('o.id = :id', { id: u.organizationId }).getOneOrFail();
      const site = await lockOwned(m, Site, dto.siteId, u.organizationId, 'Không tìm thấy công trình');
      // Sealed with the canonical id: the vault binds org:siteId as AAD and every later open uses the stored site id, never the request spelling ('007').
      const encryptedCredentials = dto.mode === 'native' ? this.vault.seal(dto.credentials, u.organizationId, site.id) : null;
      if (site.status === 'ban_nhap') throw appError('CONFLICT', 'Cần xuất bản công trình trước khi kết nối');
      // Demo orgs may hold ONE real connection only when the org row carries the migration/seed-set allowance; every other demo org keeps the 409.
      if (u.isDemo || org?.isDemo) {
        if (!flagged) throw appError('CONFLICT', 'Hãy dùng tổ chức riêng để kết nối dữ liệu thật');
        if (dto.mode !== 'native') throw appError('CONFLICT', DEMO_NATIVE_ONLY_MESSAGE); // bridge ingestion would target the real slot
        // countBy skips soft-deleted rows (deletedAt), so only live connections count toward the cap.
        if (await m.getRepository(VendorConnection).countBy({ organizationId: u.organizationId }) >= (org?.maxRealConnections ?? 1)) throw appError('CONFLICT', DEMO_CAP_MESSAGE);
      }
      if (await m.getRepository(VendorConnection).findOneBy({ organizationId: u.organizationId, siteId: site.id })) throw appError('CONFLICT', 'Công trình đã có kết nối; cập nhật xác thực hoặc tạm dừng kết nối hiện có');
      const row = await m.save(m.create(VendorConnection, { organizationId: u.organizationId, siteId: site.id, vendor: dto.vendor, mode: dto.mode, externalPlantId: dto.externalPlantId,
        config: dto.config, encryptedCredentials, enabled: true, status: 'pending', createdBy: u.userId, updatedBy: u.userId }));
      // Keep old simulation rows for audit, but all live projections must filter them out.
      await m.update(Site, { id: site.id, organizationId: u.organizationId }, { telemetrySource: 'vendor', connectorVendor: dto.vendor, connectionStatus: 'chua_ket_noi', updatedBy: u.userId });
      return { id: row.id };
    });
  }

  async owned(org: string, id: string, secrets = false): Promise<VendorConnection> {
    if (!isDecimalId(id)) throw appError('NOT_FOUND', 'Không tìm thấy kết nối');
    const q = this.ds.getRepository(VendorConnection).createQueryBuilder('c').innerJoin(Site, 's', 's.id = c.site_id AND s.organization_id = c.organization_id AND s.deleted_at IS NULL').where('c.organization_id = :org AND c.id = :id', { org, id });
    if (secrets) q.addSelect('c.encryptedCredentials');
    const c = await q.getOne();
    if (!c) throw appError('NOT_FOUND', 'Không tìm thấy kết nối');
    return c;
  }

  /** The one real connection of an allowed demo org is read-only for every user (the demo login is public): rotation is an operator DB step. Sync and authorize stay open. */
  private async assertNotLocked(organizationId: string): Promise<void> {
    if (await isFlaggedDemoOrg(this.ds, organizationId)) throw appError('CONFLICT', DEMO_LOCK_MESSAGE);
  }

  async setEnabled(u: AuthUser, id: string, enabled: boolean): Promise<void> {
    const c = await this.owned(u.organizationId, id);
    await this.assertNotLocked(u.organizationId);
    await this.ds.transaction(async (m) => {
      await lockOwned(m, Site, c.siteId, u.organizationId, 'Không tìm thấy công trình');
      const row = await lockOwned(m, VendorConnection, id, u.organizationId, 'Không tìm thấy kết nối');
      if (row.leaseId && row.lockedUntil && row.lockedUntil > new Date()) throw appError('CONFLICT', 'Kết nối đang đồng bộ, vui lòng thử lại sau');
      await m.update(VendorConnection, { id, organizationId: u.organizationId }, { enabled, status: enabled ? 'pending' : 'paused', statusMessage: null, updatedBy: u.userId });
      await m.update(Site, { id: c.siteId, organizationId: u.organizationId }, { connectionStatus: 'chua_ket_noi' });
    });
  }

  async credentials(u: AuthUser, id: string, values: Record<string, string>): Promise<void> {
    const c = await this.owned(u.organizationId, id);
    await this.assertNotLocked(u.organizationId);
    if (c.mode !== 'native') throw appError('VALIDATION', 'Bridge không dùng thông tin xác thực của hãng');
    this.fields(values, INTEGRATION_BRANDS.find((b) => b.vendor === c.vendor)!.credentialFields);
    const encryptedCredentials = this.vault.seal(values, u.organizationId, c.siteId);
    await this.ds.transaction(async (m) => {
      await lockOwned(m, Site, c.siteId, u.organizationId, 'Không tìm thấy công trình');
      const row = await lockOwned(m, VendorConnection, id, u.organizationId, 'Không tìm thấy kết nối');
      if (row.leaseId && row.lockedUntil && row.lockedUntil > new Date()) throw appError('CONFLICT', 'Kết nối đang đồng bộ');
      await m.update(VendorConnection, { id, organizationId: u.organizationId }, { encryptedCredentials, status: row.enabled ? 'pending' : 'paused', statusMessage: null, updatedBy: u.userId });
    });
  }

  async configure(u: AuthUser, id: string, config: Record<string, string>, externalPlantId: string): Promise<void> {
    const c = await this.owned(u.organizationId, id);
    await this.assertNotLocked(u.organizationId);
    this.fields(config, c.mode === 'native' ? INTEGRATION_BRANDS.find((b) => b.vendor === c.vendor)!.configFields : []);
    if (c.mode === 'native') this.nativeRules(c.vendor, externalPlantId, config);
    if (c.vendor === 'deye' && c.mode === 'native' && !['eu', 'us'].includes(config.region)) throw appError('VALIDATION', 'Máy chủ Deye phải là eu hoặc us');
    await this.ds.transaction(async (m) => {
      await lockOwned(m, Site, c.siteId, u.organizationId, 'Không tìm thấy công trình');
      const row = await lockOwned(m, VendorConnection, id, u.organizationId, 'Không tìm thấy kết nối');
      if (row.leaseId && row.lockedUntil && row.lockedUntil > new Date()) throw appError('CONFLICT', 'Kết nối đang đồng bộ');
      const hasData = await m.getRepository(VendorReading).countBy({ organizationId: u.organizationId, connectionId: id });
      if (hasData && (externalPlantId !== row.externalPlantId || config.region !== row.config.region)) throw appError('CONFLICT', 'Kết nối đã có dữ liệu, không thể đổi trạm hoặc máy chủ; hãy tạo công trình riêng');
      await m.update(VendorConnection, { id, organizationId: u.organizationId }, { config, externalPlantId, status: row.enabled ? 'pending' : 'paused', statusMessage: null, updatedBy: u.userId });
    });
  }

  async expireStale(): Promise<void> {
    await this.ds.query("UPDATE sites s SET connection_status = 'mat_ket_noi' FROM vendor_connections c WHERE c.site_id = s.id AND c.organization_id = s.organization_id AND s.telemetry_source = 'vendor' AND s.deleted_at IS NULL AND c.deleted_at IS NULL AND c.enabled = true AND c.last_sample_at IS NOT NULL AND c.last_sample_at < $1 AND s.connection_status = 'da_ket_noi'", [new Date(Date.now() - 20 * 60_000)]);
  }

  async due(): Promise<{ id: string; organizationId: string }[]> {
    return this.ds.getRepository(VendorConnection).createQueryBuilder('c').select(['c.id', 'c.organizationId', 'c.lastAttemptAt'])
      .innerJoin(Site, 's', "s.id = c.site_id AND s.organization_id = c.organization_id AND s.deleted_at IS NULL AND s.telemetry_source = 'vendor' AND s.status <> 'ban_nhap'")
      .where("c.enabled = true AND c.mode = 'native'").andWhere('(c.last_attempt_at IS NULL OR c.last_attempt_at <= :due)', { due: new Date(Date.now() - POLL_MS) })
      .andWhere('(c.locked_until IS NULL OR c.locked_until < :now)', { now: new Date() }).orderBy('c.lastAttemptAt', 'ASC', 'NULLS FIRST').take(200).getMany();
  }

  async sync(org: string, id: string): Promise<IntegrationSyncResult> {
    const before = await this.owned(org, id, true);
    if (before.mode !== 'native') throw appError('CONFLICT', 'Bridge nhận dữ liệu qua API import, không gọi API hãng');
    const leaseId = randomUUID();
    await this.ds.transaction(async (m) => {
      await lockOwned(m, Site, before.siteId, org, 'Không tìm thấy công trình');
      const c = await lockOwned(m, VendorConnection, id, org, 'Không tìm thấy kết nối');
      if (!c.enabled) throw appError('CONFLICT', 'Kết nối đang tạm dừng');
      if ((c.lockedUntil && c.lockedUntil > new Date()) || (c.lastAttemptAt && Date.now() - c.lastAttemptAt.getTime() < POLL_MS)) throw new HttpException('Kết nối vừa được đồng bộ; vui lòng đợi 5 phút', 429);
      await m.update(VendorConnection, { id, organizationId: org }, { leaseId, lockedUntil: new Date(Date.now() + 120_000), lastAttemptAt: new Date() });
    });
    try {
      // Re-read secrets after acquiring the lease: a credential update may have committed before the lease.
      const c = await this.owned(org, id, true);
      if (!c.encryptedCredentials) throw new VendorError('Kết nối chưa có thông tin xác thực');
      const opened = this.vault.open(c.encryptedCredentials, org, c.siteId);
      // Cached tokens are re-sealed into the connection's own credentials while the lease is held and unexpired.
      const persist = leaseGuardedPersist(this.ds, this.vault, org, id, c.siteId, leaseId, opened);
      const readings = await this.adapters.pull(c, { ...opened }, persist);
      return await this.ingest(org, id, readings, leaseId);
    } catch (e) {
      const message = e instanceof VendorError ? e.message : 'Đồng bộ thất bại; kiểm tra cấu hình, khóa mã hóa và quyền truy cập';
      const failed = await this.ds.getRepository(VendorConnection).update({ id, organizationId: org, leaseId }, { status: 'error', statusMessage: message, leaseId: null, lockedUntil: e instanceof VendorError && e.retryAfterSeconds > 300 ? new Date(Date.now() + e.retryAfterSeconds * 1000) : null });
      if (failed.affected) await this.ds.getRepository(Site).update({ id: before.siteId, organizationId: org }, { connectionStatus: 'mat_ket_noi' });
      throw new VendorError(message);
    }
  }

  async ingest(org: string, id: string, input: VendorReadingInput[], leaseId?: string): Promise<IntegrationSyncResult> {
    const before = await this.owned(org, id);
    if (!leaseId && before.mode !== 'bridge') throw appError('CONFLICT', 'Chỉ kết nối bridge nhận dữ liệu import');
    if (!input.length || input.length > 2000) throw appError('VALIDATION', 'Lô dữ liệu phải có 1–2.000 bản ghi');
    // Also validate native responses: upstream data is untrusted, and errors never echo values.
    for (const r of input) {
      if ((await validate(plainToInstance(ReadingDto, r), { whitelist: true, forbidNonWhitelisted: true })).length) throw new VendorError('Dữ liệu đo không đúng định dạng hoặc vượt giới hạn');
      const at = new Date(r.recordedAt).getTime();
      if (at > Date.now() + 5 * 60_000 || at < Date.now() - 400 * 86400_000) throw new VendorError('Thời gian đo phải nằm trong 400 ngày gần đây và không vượt quá hiện tại 5 phút');
    }
    try { return await this.ds.transaction(async (m) => {
      const site = await lockOwned(m, Site, before.siteId, org, 'Không tìm thấy công trình');
      const c = await lockOwned(m, VendorConnection, id, org, 'Không tìm thấy kết nối');
      if (!c.enabled || site.telemetrySource !== 'vendor') throw appError('CONFLICT', 'Kết nối không hoạt động');
      if (leaseId && (c.leaseId !== leaseId || !c.lockedUntil || c.lockedUntil <= new Date())) throw appError('CONFLICT', 'Phiên đồng bộ đã hết hạn');
      let latest = c.lastSampleAt;
      for (const r of [...input].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))) {
        let device = await m.getRepository(Device).findOne({ where: { organizationId: org, serial: r.serial }, withDeleted: true });
        if (device && (device.siteId !== site.id || device.vendor !== c.vendor || device.type !== 'inverter' || device.deletedAt)) throw appError('CONFLICT', 'Serial thuộc công trình khác, khác hãng hoặc đã bị xóa');
        if (!device) device = await m.save(m.create(Device, { organizationId: org, siteId: site.id, serial: r.serial, vendor: c.vendor, type: 'inverter', model: r.model ?? null, ratedKw: null, status: r.status, createdBy: c.createdBy, updatedBy: c.updatedBy }));
        const recordedAt = new Date(Math.floor(new Date(r.recordedAt).getTime() / 1000) * 1000);
        const previous = await m.getRepository(VendorReading).findOne({ where: { organizationId: org, connectionId: id, deviceId: device.id }, order: { recordedAt: 'DESC' } });
        const metrics = Object.fromEntries(METRICS.map((key) => [key, r[key] ?? null]));
        await m.getRepository(VendorReading).upsert({ organizationId: org, connectionId: id, siteId: site.id, deviceId: device.id, recordedAt, status: r.status, metrics }, ['connectionId', 'deviceId', 'recordedAt']);
        if (!previous || recordedAt >= previous.recordedAt) await m.update(Device, { id: device.id, organizationId: org }, { status: r.status, ...(r.model ? { model: r.model } : {}) });
        if (!latest || recordedAt > latest) latest = recordedAt;
      }
      const now = new Date();
      await m.update(VendorConnection, { id, organizationId: org }, { status: 'connected', statusMessage: null, lastSuccessAt: now, lastAttemptAt: now, lastSampleAt: latest, lockedUntil: null, leaseId: null });
      await m.update(Site, { id: site.id, organizationId: org }, { connectionStatus: latest && now.getTime() - latest.getTime() <= 20 * 60_000 ? 'da_ket_noi' : 'mat_ket_noi' });
      return { accepted: input.length, lastSampleAt: iso(latest) };
    }); } catch (e) { if (isDupKey(e)) throw appError('CONFLICT', 'Serial thiết bị đang được dùng bởi kết nối khác'); throw e; }
  }
}
