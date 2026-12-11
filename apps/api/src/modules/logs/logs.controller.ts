import { Controller, Get, Param, Query } from '@nestjs/common';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { LogsPermission, type LogEntryDto, type LogLevel, type LogListResponse } from '@dt/shared';
import { CurrentOrg, RequirePermissions } from '../../common/decorators';
import { LogQueryService } from './log-query.service';

const ID = /^[\w.:-]{1,64}$/;
class LogsQuery {
  @IsOptional() @Matches(ID) traceId?: string;
  @IsOptional() @Matches(ID) sessionId?: string;
  @IsOptional() @IsString() @MaxLength(20) userId?: string;
  @IsOptional() @IsIn(['error', 'warn', 'log', 'debug', 'verbose']) level?: LogLevel;
  @IsOptional() @IsString() @MaxLength(40) from?: string;
  @IsOptional() @IsString() @MaxLength(40) to?: string;
  @IsOptional() @IsString() @MaxLength(400) q?: string;
  @IsOptional() @IsString() @MaxLength(10) limit?: string;
  @IsOptional() @IsString() @MaxLength(40) cursor?: string;
}

/** OWNER only (`logs:read`); organization comes from the verified JWT. */
@Controller('logs')
export class LogsController {
  constructor(private readonly logs: LogQueryService) {}

  @Get()
  @RequirePermissions(LogsPermission.READ)
  list(@CurrentOrg() org: string, @Query() q: LogsQuery): Promise<LogListResponse> {
    return this.logs.list(org, { ...q, limit: q.limit === undefined ? undefined : Number(q.limit) });
  }

  @Get('trace/:traceId')
  @RequirePermissions(LogsPermission.READ)
  trace(@CurrentOrg() org: string, @Param('traceId') traceId: string): Promise<LogEntryDto[]> {
    return this.logs.trace(org, traceId);
  }
}
