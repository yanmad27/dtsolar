import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { AlertPermission as P, type AlertAnalysisDto, type AlertDto, type AlertListResponse, type DetectResult, type ListResponse } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { AlertDetectionService } from './alert-detection.service';
import { ListAlertsQuery, ListAnalysesQuery, UpdateAlertDto } from './alerts.dto';
import { AlertsService } from './alerts.service';

@Controller('alerts')
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @Get() @RequirePermissions(P.READ)
  list(@CurrentUser() u: AuthUser, @Query() q: ListAlertsQuery): Promise<AlertListResponse> { return this.alerts.list(u, q); }

  @Get(':id') @RequirePermissions(P.READ)
  get(@CurrentUser() u: AuthUser, @Param('id') id: string): Promise<AlertDto> { return this.alerts.get(u, id); }

  @Patch(':id') @RequirePermissions(P.WRITE)
  update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: UpdateAlertDto): Promise<AlertDto> { return this.alerts.markSeen(u, id, dto.seen); }

  /** Runs the analyzer and stores a NEW version (200, as the former demo route). */
  @Post(':id/analysis') @HttpCode(200) @RequirePermissions(P.ANALYZE)
  analyze(@CurrentUser() u: AuthUser, @Param('id') id: string): Promise<AlertAnalysisDto> { return this.alerts.analyze(u, id); }

  @Get(':id/analyses') @RequirePermissions(P.READ)
  analyses(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query() q: ListAnalysesQuery): Promise<ListResponse<AlertAnalysisDto>> { return this.alerts.listAnalyses(u, id, q); }

  @Get(':id/analyses/:analysisId') @RequirePermissions(P.READ)
  analysis(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('analysisId') analysisId: string): Promise<AlertAnalysisDto> { return this.alerts.getAnalysis(u, id, analysisId); }
}

@Controller('sites/:id/detect')
export class SiteDetectController {
  constructor(private readonly detection: AlertDetectionService) {}

  /** Bounded, synchronous detection for one site (no scheduler involved). */
  @Post() @HttpCode(200) @RequirePermissions(P.WRITE)
  detect(@CurrentUser() u: AuthUser, @Param('id') id: string): Promise<DetectResult> { return this.detection.detectSite({ organizationId: u.organizationId, userId: u.userId }, id); }
}
