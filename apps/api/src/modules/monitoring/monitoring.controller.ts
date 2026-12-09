import { Controller, Get, Param, Query } from '@nestjs/common';
import { MonitoringPermission as P, type ListResponse, type SiteDaySummaryDto, type SiteDeviceDto, type SiteEventDto, type SiteEventsSummary, type SiteMonitoringDto } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { PageQuery } from '../../core/pagination';
import { DayWindowQuery, MonitoringQuery, SiteEventsQuery } from './monitoring.dto';
import { MonitoringService } from './monitoring.service';

@Controller('sites/:id/monitoring')
export class MonitoringController {
  constructor(private readonly monitoring: MonitoringService) {}

  @Get() @RequirePermissions(P.READ)
  get(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query() q: MonitoringQuery): Promise<SiteMonitoringDto> {
    return this.monitoring.get(u, id, q.range, q.date);
  }

  /** Selected-day summary with the previous-day comparison (`date` or `from`/`to` at VN midnight; default the org-now day). */
  @Get('summary') @RequirePermissions(P.READ)
  summary(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query() q: DayWindowQuery): Promise<SiteDaySummaryDto> {
    return this.monitoring.daySummary(u, id, q);
  }

  /** Paged inverter list with the latest sample at or before org now. (`GET /sites/:id/devices` is the plain device registry of the devices module.) */
  @Get('devices') @RequirePermissions(P.READ)
  devices(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query() q: PageQuery): Promise<ListResponse<SiteDeviceDto>> {
    return this.monitoring.devices(u, id, q);
  }
}

@Controller('sites/:id/events')
export class SiteEventsController {
  constructor(private readonly monitoring: MonitoringService) {}

  @Get() @RequirePermissions(P.READ)
  list(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query() q: SiteEventsQuery): Promise<ListResponse<SiteEventDto, SiteEventsSummary>> {
    return this.monitoring.eventsList(u, id, q);
  }
}
