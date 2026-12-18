import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsISO8601, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import { BROWSER_TELEMETRY_KINDS, BROWSER_TELEMETRY_LIMITS as L, type BrowserTelemetryKind } from '@dt/shared';

const NOT_ALL_ZERO_32 = /^(?!0+$)[0-9a-f]{32}$/;
const NOT_ALL_ZERO_16 = /^(?!0+$)[0-9a-f]{16}$/;
const ms = { allowNaN: false, allowInfinity: false } as const;

/**
 * One flat DTO for all kinds (class-validator has no discriminated unions): kind-specific fields are required only for their kind.
 * ValidationPipe `whitelist` strips every other property, so organization/user/session in a body never reach the service.
 */
export class BrowserTelemetryEventDto {
  @IsIn(BROWSER_TELEMETRY_KINDS as readonly string[]) kind!: BrowserTelemetryKind;
  @IsISO8601({ strict: true }) @MaxLength(40) ts!: string;
  @IsOptional() @Matches(NOT_ALL_ZERO_32) traceId?: string;
  @IsOptional() @Matches(NOT_ALL_ZERO_16) spanId?: string;

  @ValidateIf((o: BrowserTelemetryEventDto) => o.kind === 'page_load' || o.route !== undefined)
  @IsString() @IsNotEmpty() @MaxLength(L.route) route?: string;

  @IsOptional() @IsNumber(ms) @Min(0) @Max(L.maxDurationMs) ttfbMs?: number;
  @IsOptional() @IsNumber(ms) @Min(0) @Max(L.maxDurationMs) domContentLoadedMs?: number;
  @IsOptional() @IsNumber(ms) @Min(0) @Max(L.maxDurationMs) loadMs?: number;
  @IsOptional() @IsNumber(ms) @Min(0) @Max(L.maxDurationMs) lcpMs?: number;

  @ValidateIf((o: BrowserTelemetryEventDto) => o.kind === 'js_error') @IsString() @IsNotEmpty() @MaxLength(L.name) name?: string;
  @ValidateIf((o: BrowserTelemetryEventDto) => o.kind === 'js_error') @IsString() @MaxLength(L.message) message?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(L.frames) @IsString({ each: true }) @MaxLength(L.frame, { each: true }) frames?: string[];
  @IsOptional() @IsInt() @Min(1) @Max(L.maxCount) count?: number;

  @ValidateIf((o: BrowserTelemetryEventDto) => o.kind === 'fetch_error') @IsString() @Matches(/^[A-Za-z]{1,10}$/) method?: string;
  @ValidateIf((o: BrowserTelemetryEventDto) => o.kind === 'fetch_error') @IsString() @IsNotEmpty() @MaxLength(L.path) path?: string;
  @IsOptional() @IsInt() @Min(0) @Max(599) status?: number;
  @IsOptional() @IsString() @Matches(/^[\w.-]{1,40}$/) errorClass?: string;
  @IsOptional() @IsNumber(ms) @Min(0) @Max(L.maxDurationMs) durationMs?: number;
  @IsOptional() @IsString() @Matches(/^[\w.:-]{8,64}$/) requestId?: string;
}

export class BrowserTelemetryBatchDto {
  @IsArray() @ArrayMaxSize(L.maxEvents) @ValidateNested({ each: true }) @Type(() => BrowserTelemetryEventDto)
  events!: BrowserTelemetryEventDto[];
}
