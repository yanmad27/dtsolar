import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { DeviceDto } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { appError } from '../../core/errors';
import { TenantCrudService } from '../../core/tenant-crud.service';
import { Device } from '../../database/entities/device.entity';
import { Site } from '../../database/entities/site.entity';
import { lockOwned } from '../../database/lock-owned';
import type { CreateDeviceDto, UpdateDeviceDto } from './devices.dto';

export const toDeviceDto = (d: Device): DeviceDto => ({
  id: d.id, siteId: d.siteId, type: d.type, vendor: d.vendor, model: d.model, serial: d.serial,
  ratedKw: d.ratedKw === null ? null : Number(d.ratedKw), status: d.status,
  createdAt: d.createdAt.toISOString(), updatedAt: d.updatedAt.toISOString(),
});

@Injectable()
export class DevicesService extends TenantCrudService<Device> {
  protected readonly notFoundMessage = 'Không tìm thấy thiết bị';
  protected readonly duplicateMessage = 'Số serial thiết bị đã tồn tại';
  protected readonly alias = 'd';

  constructor(@InjectRepository(Device) repo: Repository<Device>) { super(repo); }

  async listBySite(u: AuthUser, siteId: string): Promise<DeviceDto[]> {
    await this.assertOwned(Site, siteId, u, 'Không tìm thấy công trình');
    return this.devicesOfSites(u, [siteId]).then((rows) => rows.map(toDeviceDto));
  }

  /** Devices of already-verified sites of the caller's org. */
  async devicesOfSites(u: AuthUser, siteIds: string[]): Promise<Device[]> {
    if (!siteIds.length) return [];
    return this.queryOwned(u, (qb) => qb.andWhere('d.site_id IN (:...siteIds)', { siteIds }).orderBy('d.type', 'ASC').addOrderBy('d.serial', 'ASC')).getMany();
  }

  /** Validates the site and inserts the device in ONE transaction under the site row lock (site delete takes the same lock). */
  async create(u: AuthUser, siteId: string, dto: CreateDeviceDto): Promise<DeviceDto> {
    try {
      return await this.repo.manager.transaction(async (m) => {
        const site = await lockOwned(m, Site, siteId, u.organizationId, 'Không tìm thấy công trình');
        if (site.telemetrySource === 'vendor') throw appError('CONFLICT', 'Thiết bị được quản lý bởi kết nối dữ liệu thật');
        const { ratedKw, ...rest } = dto;
        const row = await m.save(m.create(Device, {
          ...rest, siteId: site.id, ratedKw: ratedKw == null ? null : String(ratedKw),
          organizationId: u.organizationId, createdBy: u.userId, updatedBy: u.userId,
        }));
        return toDeviceDto(row);
      });
    } catch (e) { throw this.mapDup(e); }
  }

  async get(u: AuthUser, id: string): Promise<DeviceDto> {
    return toDeviceDto(await this.findOwned(u, id));
  }

  async update(u: AuthUser, id: string, dto: UpdateDeviceDto): Promise<DeviceDto> {
    const { type, vendor, status, serial, ratedKw, ...optional } = dto; // required columns: null/undefined means "unchanged"
    const patch: Partial<Device> = { ...optional };
    if (ratedKw !== undefined) patch.ratedKw = ratedKw === null ? null : String(ratedKw);
    if (type) patch.type = type;
    if (vendor) patch.vendor = vendor;
    if (status) patch.status = status;
    if (serial) patch.serial = serial;
    const current = await this.findOwned(u, id);
    try {
      return await this.repo.manager.transaction(async (m) => {
        const site = await lockOwned(m, Site, current.siteId, u.organizationId, 'Không tìm thấy công trình');
        if (site.telemetrySource === 'vendor') throw appError('CONFLICT', 'Thiết bị được quản lý bởi kết nối dữ liệu thật');
        const row = await lockOwned(m, Device, id, u.organizationId, this.notFoundMessage);
        Object.assign(row, patch, { updatedBy: u.userId });
        return toDeviceDto(await m.save(row));
      });
    } catch (e) { throw this.mapDup(e); }
  }

  async remove(u: AuthUser, id: string): Promise<void> {
    const current = await this.findOwned(u, id);
    await this.repo.manager.transaction(async (m) => {
      const site = await lockOwned(m, Site, current.siteId, u.organizationId, 'Không tìm thấy công trình');
      if (site.telemetrySource === 'vendor') throw appError('CONFLICT', 'Thiết bị được quản lý bởi kết nối dữ liệu thật');
      await lockOwned(m, Device, id, u.organizationId, this.notFoundMessage);
      await m.update(Device, { id, organizationId: u.organizationId }, { updatedBy: u.userId });
      await m.softDelete(Device, { id, organizationId: u.organizationId });
    });
  }
}
