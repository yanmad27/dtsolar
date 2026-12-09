import { Controller, Get, Param, Query } from '@nestjs/common';
import { MonitoringPermission as P, type SiteMonitoringDto } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { MonitoringQuery } from './monitoring.dto';
import { MonitoringService } from './monitoring.service';

@Controller('sites/:id/monitoring')
export class MonitoringController {
  constructor(private readonly monitoring: MonitoringService) {}

  @Get() @RequirePermissions(P.READ)
  get(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query() q: MonitoringQuery): Promise<SiteMonitoringDto> {
    return this.monitoring.get(u, id, q.range, q.date);
  }
}
