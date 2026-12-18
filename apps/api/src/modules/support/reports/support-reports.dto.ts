import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import {
  SUPPORT_REPORT_DESCRIPTION_MAX, SUPPORT_REPORT_DESCRIPTION_MIN, SUPPORT_REPORT_MAX_CLIENT_EVENTS,
  type ClientEvent, type CreateSupportReportRequest,
} from '@dt/shared';
import { isOtelTraceId, redactString, sanitizeUrl } from '@dt/shared';

class ViewportDto {
  @IsInt() @Min(0) @Max(100000) w!: number;
  @IsInt() @Min(0) @Max(100000) h!: number;
}

export class CreateSupportReportDto implements CreateSupportReportRequest {
  @IsString() @MinLength(SUPPORT_REPORT_DESCRIPTION_MIN) @MaxLength(SUPPORT_REPORT_DESCRIPTION_MAX) description!: string;
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsString() @MaxLength(255) route!: string;
  @IsBoolean() includeDiagnostics!: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(SUPPORT_REPORT_MAX_CLIENT_EVENTS) clientEvents?: ClientEvent[];
  /** Accepted for contract compatibility and IGNORED: the session id comes from the X-Session-Id request context only. */
  @IsOptional() @IsString() @MaxLength(64) sessionId?: string;
  @IsOptional() @IsString() @MaxLength(500) userAgent?: string;
  @IsOptional() @ValidateNested() @Type(() => ViewportDto) viewport?: ViewportDto;
}

const str = (v: unknown, max: number): string => (typeof v === 'string' ? redactString(v, { pii: true, maxLen: max * 2 }).slice(0, max) : '');
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : 0);
const traceOf = (v: unknown): string | undefined => (typeof v === 'string' && /^[\w.:-]{1,64}$/.test(v) ? v : undefined);

/** Whitelist by type, rebuild from known fields only, cap sizes, redact (PII on). Unknown types/shapes are dropped. */
export function sanitizeClientEvents(raw: unknown): ClientEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: ClientEvent[] = [];
  for (const e of raw.slice(0, SUPPORT_REPORT_MAX_CLIENT_EVENTS)) {
    if (!e || typeof e !== 'object') continue;
    const o = e as Record<string, unknown>;
    const t = num(o.t);
    switch (o.type) {
      case 'console': out.push({ t, type: 'console', level: o.level === 'warn' ? 'warn' : 'error', msg: str(o.msg, 500) }); break;
      case 'error': case 'rejection': out.push({ t, type: o.type, msg: str(o.msg, 500), ...(typeof o.stack === 'string' ? { stack: str(o.stack, 1500) } : {}) }); break;
      case 'net': out.push({
        t, type: 'net', method: str(o.method, 8), path: redactString(sanitizeUrl(typeof o.path === 'string' ? o.path : '').slice(0, 255), { pii: true }),
        status: num(o.status), ms: num(o.ms), ...(traceOf(o.traceId) ? { traceId: traceOf(o.traceId) } : {}), ...(isOtelTraceId(o.otelTraceId) ? { otelTraceId: o.otelTraceId } : {}), ...(typeof o.error === 'string' ? { error: str(o.error, 200) } : {}),
      }); break;
      case 'route': out.push({ t, type: 'route', path: redactString(sanitizeUrl(typeof o.path === 'string' ? o.path : '').slice(0, 255), { pii: true }) }); break;
      case 'click': out.push({ t, type: 'click', target: str(o.target, 200) }); break;
      case 'mouse': out.push({ t, type: 'mouse', x: num(o.x), y: num(o.y), moves: num(o.moves) }); break;
      default: break;
    }
  }
  return out;
}
