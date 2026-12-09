import { Controller, Get } from '@nestjs/common';
import { PermissionCode as P, type DashboardData } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { DashboardService } from './dashboard.service';

@Controller()
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('dashboard') @RequirePermissions(P.DASHBOARD_READ)
  get(@CurrentUser() u: AuthUser): Promise<DashboardData> { return this.dashboard.get(u); }
}
