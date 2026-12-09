import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { DevicePermission as P } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { CreateDeviceDto, UpdateDeviceDto } from './devices.dto';
import { DevicesService } from './devices.service';

@Controller()
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Get('sites/:siteId/devices') @RequirePermissions(P.READ)
  listBySite(@CurrentUser() u: AuthUser, @Param('siteId') siteId: string) { return this.devices.listBySite(u, siteId); }

  @Post('sites/:siteId/devices') @RequirePermissions(P.WRITE)
  create(@CurrentUser() u: AuthUser, @Param('siteId') siteId: string, @Body() dto: CreateDeviceDto) { return this.devices.create(u, siteId, dto); }

  @Get('devices/:id') @RequirePermissions(P.READ)
  get(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.devices.get(u, id); }

  @Patch('devices/:id') @RequirePermissions(P.WRITE)
  update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: UpdateDeviceDto) { return this.devices.update(u, id, dto); }

  @Delete('devices/:id') @HttpCode(204) @RequirePermissions(P.WRITE)
  async remove(@CurrentUser() u: AuthUser, @Param('id') id: string) { await this.devices.remove(u, id); }
}
