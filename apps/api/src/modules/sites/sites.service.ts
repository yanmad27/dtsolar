import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SITE_PUBLISH_REQUIRED, SiteStagePermission, type ConnectorVendor, type SiteDetailDto, type SiteDto, type SiteListResponse, type SiteStatus, type SiteSummary } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { appError, dupKeyConstraint, isDupKey } from '../../core/errors';
import { ciLike, envelope, likeContains } from '../../core/pagination';
import { TenantCrudService } from '../../core/tenant-crud.service';
import { Customer } from '../../database/entities/customer.entity';
import { Device } from '../../database/entities/device.entity';
import { Site } from '../../database/entities/site.entity';
import { lockOwned } from '../../database/lock-owned';
import { ConnectorRegistry } from '../connectors/connector.registry';
import { ensureSimulation } from '../telemetry/telemetry.generator';
import { Clock } from '../../core/clock';
import { TelemetryQueue } from '../telemetry/telemetry.queue';
import { DevicesService, toDeviceDto } from '../devices/devices.service';
import { DEMO_SITE_LOCKED_MESSAGE, isFlaggedDemoOrg } from '../integrations/demo-allowance';
import { StageHistoryService, buildStageDates } from './stage-history.service';
import type { CreateSiteDto, ListSitesQuery, UpdateSiteDto } from './sites.dto';

const NO_CUSTOMER = 'Không tìm thấy khách hàng';
const PUBLISH_LABELS: Record<(typeof SITE_PUBLISH_REQUIRED)[number], string> = {
  address: 'Địa chỉ', systemType: 'Loại hệ thống', capacityKwp: 'Công suất', inverterCount: 'Số lượng inverter', connectorVendor: 'Hãng inverter', commissioningDate: 'Ngày vận hành',
};
const num = (v: string | null): number | null => (v === null ? null : Number(v));

export const toSiteDto = (s: Site, customerName: string | null, deviceCount: number, vendors: ConnectorVendor[] = s.connectorVendor ? [s.connectorVendor] : []): SiteDto => ({
  telemetrySource: s.telemetrySource, id: s.id, customerId: s.customerId, customerName, name: s.name, slug: s.slug, code: s.code, address: s.address, province: s.province,
  latitude: num(s.latitude), longitude: num(s.longitude), capacityKwp: Number(s.capacityKwp),
  commissioningDate: s.commissioningDate, lifecycleStage: s.lifecycleStage, status: s.status,
  connectorVendor: s.connectorVendor, vendors: vendors.length ? vendors : s.connectorVendor ? [s.connectorVendor] : [], connectorConfig: s.connectorConfig, deviceCount,
  systemType: s.systemType, inverterCount: s.inverterCount, connectionStatus: s.connectionStatus, notes: s.notes, isDraft: s.status === 'ban_nhap',
  createdAt: s.createdAt.toISOString(), updatedAt: s.updatedAt.toISOString(),
});

/** "NM ĐMT Long An 1" → "nm-dmt-long-an-1". */
export const slugify = (name: string): string =>
  name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90) || 'cong-trinh';

@Injectable()
export class SitesService extends TenantCrudService<Site> {
  protected readonly notFoundMessage = 'Không tìm thấy công trình';
  protected readonly duplicateMessage = 'Slug hoặc mã công trình đã tồn tại';
  protected readonly alias = 's';
  private readonly log = new Logger(SitesService.name);

  constructor(@InjectRepository(Site) repo: Repository<Site>, private readonly devices: DevicesService, private readonly connectors: ConnectorRegistry, private readonly telemetry: TelemetryQueue, private readonly clock: Clock, private readonly stages: StageHistoryService) { super(repo); }

  async list(u: AuthUser, q: ListSitesQuery): Promise<SiteListResponse> {
    const { rows, total, page, pageSize } = await this.queryOwned(u, (qb) => {
      if (q.q) qb.andWhere(`(${['s.name', 's.slug', 's.code', 's.address'].map((c) => ciLike(c, ':like')).join(' OR ')})`, { like: likeContains(q.q) });
      if (q.status) qb.andWhere('s.status = :status', { status: q.status });
      if (q.lifecycleStage) qb.andWhere('s.lifecycle_stage = :stage', { stage: q.lifecycleStage });
      if (q.connectorVendor) qb.andWhere('s.connector_vendor = :vendor', { vendor: q.connectorVendor });
      if (q.customerId) qb.andWhere('s.customer_id = :customerId', { customerId: q.customerId });
      if (q.province) qb.andWhere('s.province = :province', { province: q.province });
    }).getPage(q, { sortable: { name: 's.name COLLATE "vi_icu"', capacityKwp: 's.capacity_kwp', status: 's.status', createdAt: 's.created_at' }, defaultSort: 'name' });
    const names = await this.customerNames(u, rows.map((r) => r.customerId));
    const counts = await this.deviceCounts(u, rows.map((r) => r.id));
    const vendors = await this.deviceVendors(u, rows.map((r) => r.id));
    return { ...envelope(rows.map((r) => toSiteDto(r, names.get(r.customerId) ?? null, counts.get(r.id) ?? 0, vendors.get(r.id))), total, page, pageSize), summary: await this.summary(u) };
  }

  async summary(u: AuthUser): Promise<SiteSummary> {
    const rows = await this.queryOwned(u, (qb) => qb.andWhere("s.status <> 'ban_nhap'").select('s.status', 'status').addSelect('COUNT(*)', 'n').groupBy('s.status'))
      .getRawMany<{ status: SiteStatus; n: string }>();
    // Capacity is summed and rounded by PostgreSQL (exact DECIMAL arithmetic), never by adding JS floats.
    const tot = await this.queryOwned(u, (qb) => qb.andWhere("s.status <> 'ban_nhap'").select('COUNT(*)', 'n').addSelect('ROUND(COALESCE(SUM(s.capacity_kwp), 0) / 1000, 2)', 'mwp'))
      .getRawOne<{ n: string; mwp: string }>();
    const byStatus: Record<SiteStatus, number> = { dang_hoat_dong: 0, giam_hieu_suat: 0, su_co: 0, ngung_hoat_dong: 0, ban_nhap: 0 };
    for (const r of rows) byStatus[r.status] = Number(r.n);
    // devices of live, non-draft sites only (soft-deleted/draft sites do not count)
    const dev = Number((await this.repo.manager.getRepository(Device).createQueryBuilder('d')
      .innerJoin(Site, 's', "s.id = d.site_id AND s.organization_id = d.organization_id AND s.deleted_at IS NULL AND s.status <> 'ban_nhap'")
      .where('d.organization_id = :org', { org: u.organizationId }).select('COUNT(*)', 'n').getRawOne<{ n: string }>())?.n ?? 0);
    return { total: Number(tot?.n ?? 0), capacityMwp: Number(tot?.mwp ?? 0), deviceCount: dev, byStatus };
  }

  /** Real id of a site of the caller's org by slug (null when absent). */
  async idBySlug(u: AuthUser, slug: string): Promise<string | null> {
    return (await this.queryOwned(u, (qb) => qb.andWhere('s.slug = :slug', { slug })).getOne())?.id ?? null;
  }

  async get(u: AuthUser, id: string): Promise<SiteDetailDto> {
    const site = await this.findOwned(u, id);
    const customer = await this.assertOwned(Customer, site.customerId, u, NO_CUSTOMER);
    const devices = await this.devices.devicesOfSites(u, [site.id]);
    const history = (await this.stages.rowsOf(this.repo.manager, u.organizationId, [site.id])).get(site.id) ?? [];
    return {
      stageDates: buildStageDates(site, history),
      ...toSiteDto(site, customer.name, devices.length, [...new Set(devices.map((d) => d.vendor))].sort()),
      customer: { id: customer.id, code: customer.code, name: customer.name, type: customer.type, status: customer.status, province: customer.province },
      devices: devices.map(toDeviceDto),
    };
  }

  /** Site + all its devices in ONE transaction: any bad device (e.g. duplicate serial) rolls the whole site back. */
  async create(u: AuthUser, dto: CreateSiteDto): Promise<SiteDetailDto> {
    this.connectors.assertConfig(dto.connectorVendor ?? null, dto.connectorConfig ?? null);
    const serials = (dto.devices ?? []).map((d) => d.serial);
    if (new Set(serials).size !== serials.length) throw appError('CONFLICT', 'Số serial thiết bị bị trùng trong yêu cầu');
    const draft = dto.status === 'ban_nhap';
    const explicitSlug = dto.slug;
    for (let attempt = 0; ; attempt++) {
      const slug = explicitSlug ?? slugify(dto.name) + (attempt ? `-${attempt + 1}` : '');
      try {
        const id = await this.repo.manager.transaction(async (m) => {
          const customer = await lockOwned(m, Customer, dto.customerId, u.organizationId, NO_CUSTOMER);
          const audit = { organizationId: u.organizationId, createdBy: u.userId, updatedBy: u.userId };
          const site = await m.save(m.create(Site, {
            ...audit, customerId: customer.id, name: dto.name, slug, code: dto.code ?? null, address: dto.address ?? null, province: dto.province ?? null,
            latitude: dto.latitude === undefined || dto.latitude === null ? null : String(dto.latitude),
            longitude: dto.longitude === undefined || dto.longitude === null ? null : String(dto.longitude),
            capacityKwp: String(dto.capacityKwp ?? 0), commissioningDate: dto.commissioningDate ?? null,
            lifecycleStage: dto.lifecycleStage ?? 'van_hanh', status: dto.status ?? 'dang_hoat_dong',
            connectorVendor: dto.connectorVendor ?? null, connectorConfig: dto.connectorConfig ?? null,
            systemType: dto.systemType ?? null, inverterCount: dto.inverterCount ?? null, connectionStatus: dto.connectionStatus ?? 'chua_ket_noi', notes: dto.notes ?? null,
          }));
          await this.stages.record(m, u, site.id, null, site.lifecycleStage, await this.clock.now(u.organizationId, m), null);
          for (const d of dto.devices ?? []) {
            await m.save(m.create(Device, {
              ...audit, siteId: site.id, type: d.type, vendor: d.vendor, model: d.model ?? null, serial: d.serial,
              ratedKw: d.ratedKw === undefined || d.ratedKw === null ? null : String(d.ratedKw), status: d.status ?? 'online',
            }));
          }
          if (!draft) await ensureSimulation(m, u.organizationId, site.id, await this.clock.now(u.organizationId, m), { profile: dto.simulationProfile }); // scenario row; default output_drop (drafts get it on publish)
          return site.id;
        });
        if (!draft) await this.enqueueTelemetry(u, id);
        return await this.get(u, id);
      } catch (e) {
        if (!isDupKey(e)) throw e;
        const constraint = dupKeyConstraint(e);
        if (constraint === 'uq_devices_org_serial') throw new ConflictException('Số serial thiết bị đã tồn tại');
        if (constraint === 'uq_sites_org_code') throw new ConflictException('Mã công trình đã tồn tại');
        if (explicitSlug || attempt >= 5) throw new ConflictException('Slug công trình đã tồn tại'); // generated slug collided: retry up to 5x
      }
    }
  }

  /** Best effort: a Redis outage must not fail the create; `POST /sites/:id/telemetry/simulate` (or the 15-min refresh job) repairs it. */
  private async enqueueTelemetry(u: AuthUser, siteId: string): Promise<void> {
    try { await this.telemetry.enqueueGenerateSite(u, siteId); } catch (e) { this.log.warn(`telemetry enqueue failed for site ${siteId}: ${(e as Error).message}`); }
  }

  async update(u: AuthUser, id: string, dto: UpdateSiteDto): Promise<SiteDetailDto> {
    const { customerId, name, slug, capacityKwp, lifecycleStage, status, latitude, longitude, ...optional } = dto; // required columns: null/undefined = unchanged
    try {
      await this.repo.manager.transaction(async (m) => {
        const row = await lockOwned(m, Site, id, u.organizationId, this.notFoundMessage);
        if (row.telemetrySource === 'vendor' && (dto.connectorVendor !== undefined || dto.connectorConfig !== undefined || dto.connectionStatus !== undefined)) throw appError('CONFLICT', 'Cập nhật kết nối dữ liệu thật tại trang công trình → Kết nối inverter');
        if (customerId) await lockOwned(m, Customer, customerId, u.organizationId, NO_CUSTOMER); // reassign: same parent lock as create/delete
        const patch: Partial<Site> = Object.fromEntries(Object.entries(optional).filter(([, v]) => v !== undefined)) as Partial<Site>; // DTO fields default to undefined: never overwrite loaded values
        if (customerId) patch.customerId = customerId;
        if (name) patch.name = name;
        if (slug) patch.slug = slug;
        if (capacityKwp !== undefined) patch.capacityKwp = String(capacityKwp);
        if (lifecycleStage) patch.lifecycleStage = lifecycleStage;
        if (status) patch.status = status;
        if (latitude !== undefined) patch.latitude = latitude === null ? null : String(latitude);
        if (longitude !== undefined) patch.longitude = longitude === null ? null : String(longitude);
        if (status && row.status === 'ban_nhap' && status !== 'ban_nhap') throw appError('VALIDATION', 'Dùng thao tác xuất bản để đưa bản nháp vào vận hành');
        if (status === 'ban_nhap' && row.status !== 'ban_nhap') throw appError('VALIDATION', 'Công trình đã xuất bản không thể chuyển về bản nháp');
        const prevStage = row.lifecycleStage;
        // Changing the stage through PATCH needs the same permission as POST /stage-transitions.
        if (lifecycleStage && lifecycleStage !== prevStage && !u.permissions.includes(SiteStagePermission.WRITE)) throw appError('FORBIDDEN');
        Object.assign(row, patch, { updatedBy: u.userId });
        this.connectors.assertConfig(row.connectorVendor, row.connectorConfig); // effective vendor + config
        await m.save(row);
        if (row.lifecycleStage !== prevStage) await this.stages.record(m, u, row.id, prevStage, row.lifecycleStage, await this.stages.nextEnteredAt(m, u, row.id, null), null); // PATCH keeps the history complete
      });
    } catch (e) { throw this.mapDup(e); }
    return this.get(u, id);
  }

  /** Draft -> `dang_hoat_dong`: every `SITE_PUBLISH_REQUIRED` field must be filled (400 listing the Vietnamese gaps), then the simulation scenario starts. */
  async publish(u: AuthUser, id: string): Promise<SiteDetailDto> {
    await this.repo.manager.transaction(async (m) => {
      const row = await lockOwned(m, Site, id, u.organizationId, this.notFoundMessage);
      if (row.status !== 'ban_nhap') throw appError('CONFLICT', 'Công trình đã được xuất bản');
      const missing = SITE_PUBLISH_REQUIRED.filter((k) => {
        if (k === 'capacityKwp') return !(Number(row.capacityKwp) > 0);
        if (k === 'inverterCount') return !row.inverterCount || row.inverterCount < 1;
        return row[k] === null || row[k] === undefined || row[k] === '';
      });
      if (missing.length) throw appError('VALIDATION', `Thiếu thông tin bắt buộc: ${missing.map((k) => PUBLISH_LABELS[k]).join(', ')}`);
      Object.assign(row, { status: 'dang_hoat_dong', updatedBy: u.userId });
      await m.save(row);
      await ensureSimulation(m, u.organizationId, row.id, await this.clock.now(u.organizationId, m), {});
    });
    await this.enqueueTelemetry(u, id);
    return this.get(u, id);
  }

  /** Soft-deletes the site and its devices together, under the site row lock (device create takes the same lock). */
  async remove(u: AuthUser, id: string): Promise<void> {
    await this.repo.manager.transaction(async (m) => {
      const site = await lockOwned(m, Site, id, u.organizationId, this.notFoundMessage);
      // The one real connection of a flagged demo org must outlive public demo users: its site cannot be deleted (and so neither can its customer).
      if (site.telemetrySource === 'vendor' && (await isFlaggedDemoOrg(m, u.organizationId))) throw appError('CONFLICT', DEMO_SITE_LOCKED_MESSAGE);
      await m.update(Device, { siteId: site.id, organizationId: u.organizationId }, { updatedBy: u.userId });
      await m.softDelete(Device, { siteId: site.id, organizationId: u.organizationId });
      await m.update(Site, { id: site.id, organizationId: u.organizationId }, { updatedBy: u.userId });
      await m.softDelete(Site, { id: site.id, organizationId: u.organizationId });
    });
  }

  private async customerNames(u: AuthUser, ids: string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    const rows = await this.repo.manager.getRepository(Customer).createQueryBuilder('c')
      .select(['c.id', 'c.name']).where('c.organization_id = :org AND c.id IN (:...ids)', { org: u.organizationId, ids: [...new Set(ids)] }).getMany();
    return new Map(rows.map((c) => [c.id, c.name]));
  }

  /** Distinct device vendors per site (sorted), for multi-vendor sites. */
  private async deviceVendors(u: AuthUser, siteIds: string[]): Promise<Map<string, ConnectorVendor[]>> {
    if (!siteIds.length) return new Map();
    const rows = await this.repo.manager.getRepository(Device).createQueryBuilder('d')
      .select('d.site_id', 'siteId').addSelect('d.vendor', 'vendor').distinct(true)
      .where('d.organization_id = :org AND d.deleted_at IS NULL AND d.site_id IN (:...siteIds)', { org: u.organizationId, siteIds }).orderBy('d.vendor').getRawMany<{ siteId: string; vendor: ConnectorVendor }>();
    const out = new Map<string, ConnectorVendor[]>();
    for (const r of rows) out.set(String(r.siteId), [...(out.get(String(r.siteId)) ?? []), r.vendor]);
    return out;
  }

  private async deviceCounts(u: AuthUser, siteIds: string[]): Promise<Map<string, number>> {
    if (!siteIds.length) return new Map();
    const rows = await this.repo.manager.getRepository(Device).createQueryBuilder('d')
      .select('d.site_id', 'siteId').addSelect('COUNT(*)', 'n')
      .where('d.organization_id = :org AND d.site_id IN (:...siteIds)', { org: u.organizationId, siteIds }).groupBy('d.site_id').getRawMany<{ siteId: string; n: string }>();
    return new Map(rows.map((r) => [String(r.siteId), Number(r.n)]));
  }
}
