import { Body, Controller, Param, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { MonitoringPermission as P, type SimulateTelemetryResult } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { SimulateTelemetryDto } from './telemetry.dto';
import { TelemetryService } from './telemetry.service';

@Controller('sites/:id/telemetry')
export class TelemetryController {
  constructor(private readonly telemetry: TelemetryService) {}

  /** 200 `completed` (regenerated within the request) or 202 `queued` (worker job). */
  @Post('simulate') @RequirePermissions(P.SIMULATE)
  async simulate(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: SimulateTelemetryDto, @Res({ passthrough: true }) res: Response): Promise<SimulateTelemetryResult> {
    const out = await this.telemetry.simulate(u, id, dto);
    res.status(out.status === 'queued' ? 202 : 200);
    return out;
  }
}
