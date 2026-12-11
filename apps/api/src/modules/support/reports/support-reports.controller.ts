import { Body, Controller, Get, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { SupportPermission, type SupportReportDetailDto, type SupportReportDto, type SupportReportListResponse } from '@dt/shared';
import { AuthOnly, CurrentUser, RequirePermissions, type AuthUser } from '../../../common/decorators';
import { CreateSupportReportDto } from './support-reports.dto';
import { SupportReportsService } from './support-reports.service';

class ListQuery {
  @IsOptional() @IsString() @MaxLength(20) cursor?: string;
  @IsOptional() @IsString() @MaxLength(5) limit?: string;
}

@Controller('support/reports')
export class SupportReportsController {
  constructor(private readonly reports: SupportReportsService) {}

  /** Any logged-in user. 202 for a new report, 200 when it repeats a report of the same user within 10 minutes. */
  @AuthOnly()
  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() body: CreateSupportReportDto, @Res({ passthrough: true }) res: Response): Promise<SupportReportDto> {
    const { dto, duplicate } = await this.reports.create(u, body);
    res.status(duplicate ? 200 : 202);
    return dto;
  }

  @RequirePermissions(SupportPermission.REPORTS_READ)
  @Get()
  list(@CurrentUser() u: AuthUser, @Query() q: ListQuery): Promise<SupportReportListResponse> {
    return this.reports.list(u, q.cursor, q.limit === undefined ? undefined : Number(q.limit));
  }

  @AuthOnly()
  @Get(':id/status')
  @HttpCode(200)
  status(@CurrentUser() u: AuthUser, @Param('id') id: string): Promise<SupportReportDto> { return this.reports.status(u, id); }

  /** support_reports:read sees the org's reports; any other user only their own. */
  @AuthOnly()
  @Get(':id')
  detail(@CurrentUser() u: AuthUser, @Param('id') id: string): Promise<SupportReportDetailDto> { return this.reports.detail(u, id); }
}
