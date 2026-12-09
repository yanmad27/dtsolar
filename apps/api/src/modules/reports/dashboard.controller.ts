import { Controller, Get, Query } from '@nestjs/common';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { PermissionCode as P, type DashboardData } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { DashboardService } from './dashboard.service';

/** `from`/`to`: ISO instants (VN midnight) or `YYYY-MM-DD` (VN day start); both or neither (default = the org's 7 VN days ending today). */
export class DashboardQuery {
  @IsOptional() @IsString() @MaxLength(40) from?: string;
  @IsOptional() @IsString() @MaxLength(40) to?: string;
}

@Controller()
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('dashboard') @RequirePermissions(P.DASHBOARD_READ)
  get(@CurrentUser() u: AuthUser, @Query() q: DashboardQuery): Promise<DashboardData> { return this.dashboard.get(u, q); }
}
