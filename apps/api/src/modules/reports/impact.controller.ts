import { Controller, Get, Query } from '@nestjs/common';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ReportsPermission, type ImpactMetrics } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { ImpactService } from './impact.service';

/** `from`/`to`: `YYYY-MM-DD` VN days (from inclusive, to exclusive); both or neither (default = the 30 VN days ending today). */
export class ImpactQuery {
  @IsOptional() @IsString() @MaxLength(10) from?: string;
  @IsOptional() @IsString() @MaxLength(10) to?: string;
}

@Controller('reports')
export class ImpactController {
  constructor(private readonly impact: ImpactService) {}

  @Get('impact') @RequirePermissions(ReportsPermission.REPORTS_READ)
  get(@CurrentUser() u: AuthUser, @Query() q: ImpactQuery): Promise<ImpactMetrics> { return this.impact.get(u, q); }
}
