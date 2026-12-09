import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { PermissionCode } from '@dt/shared';
import { RequirePermissions } from '../../common/decorators';
import { MaintenanceQueueService } from './maintenance-queue.service';

class PurgeDto {
  @IsOptional() @IsInt() @Min(1) @Max(3650) retentionDays?: number;
}

@Controller('maintenance/jobs')
export class MaintenanceController {
  constructor(private readonly queue: MaintenanceQueueService) {}

  @Post('purge-refresh-tokens')
  @HttpCode(202)
  @RequirePermissions(PermissionCode.SYSTEM_JOBS)
  async purge(@Body() body: PurgeDto): Promise<{ jobId: string }> {
    return { jobId: await this.queue.enqueuePurgeRefreshTokens({ retentionDays: body.retentionDays }) };
  }
}
