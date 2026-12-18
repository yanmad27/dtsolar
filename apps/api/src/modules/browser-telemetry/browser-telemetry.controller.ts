import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { BrowserTelemetryPermission } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { BrowserTelemetryRequestGuard } from './browser-telemetry-request.guard';
import { BrowserTelemetryBatchDto } from './browser-telemetry.dto';
import { BrowserTelemetryService } from './browser-telemetry.service';

@Controller('telemetry')
export class BrowserTelemetryController {
  constructor(private readonly svc: BrowserTelemetryService) {}

  /** organizationId/userId come from the JWT only; the body has no such fields (whitelist strips them). Always 204. */
  @RequirePermissions(BrowserTelemetryPermission.WRITE)
  @UseGuards(BrowserTelemetryRequestGuard)
  @Post('browser')
  @HttpCode(204)
  async ingest(@CurrentUser() u: AuthUser, @Body() body: BrowserTelemetryBatchDto): Promise<void> {
    await this.svc.ingest(u.organizationId, u.userId, body);
  }
}
