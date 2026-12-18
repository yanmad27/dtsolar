import { definePermissions } from '../core/permissions';

/** Browser telemetry write (#403). Every role gets it: it only feeds the private observability stack, never the DB. */
export const BrowserTelemetryPermission = definePermissions(
  { WRITE: 'browser_telemetry.write' },
  {
    MANAGER: ['browser_telemetry.write'],
    TECHNICIAN: ['browser_telemetry.write'],
    VIEWER: ['browser_telemetry.write'],
  },
);

export type BrowserTelemetryKind = 'page_load' | 'js_error' | 'fetch_error';
export const BROWSER_TELEMETRY_KINDS: readonly BrowserTelemetryKind[] = ['page_load', 'js_error', 'fetch_error'];

/** Fields every event carries. Org, user and session are NEVER in the body: the api takes them from the JWT. */
interface BrowserEventBase {
  /** COMPLETION time of the event for every kind (page loaded, error thrown, fetch settled), ISO-8601 UTC. The api clamps it to ±BROWSER_TELEMETRY_LIMITS.tsSkewMs of now; durations are measured back from it. */
  ts: string;
  /** Browser trace id (32 lowercase hex, not all zeros): the trace of the api request that caused the event. */
  traceId?: string;
  /** Browser span id (16 lowercase hex, not all zeros). */
  spanId?: string;
}

export interface BrowserPageLoadEvent extends BrowserEventBase {
  kind: 'page_load';
  /** Route template, e.g. `/sites/[siteId]/monitoring`; never a concrete URL. */
  route: string;
  /** Timings in ms. */
  ttfbMs?: number;
  domContentLoadedMs?: number;
  loadMs?: number;
  /** Largest contentful paint, ms. */
  lcpMs?: number;
}

export interface BrowserJsErrorEvent extends BrowserEventBase {
  kind: 'js_error';
  name: string;
  /** ≤ BROWSER_TELEMETRY_LIMITS.message chars. */
  message: string;
  /** ≤ 5 frames of ≤ 200 chars; URLs inside are sanitised by the api. */
  frames?: string[];
  route?: string;
  /** Repeats of the same fingerprint since the last report (client-side dedup). */
  count?: number;
}

export interface BrowserFetchErrorEvent extends BrowserEventBase {
  kind: 'fetch_error';
  method: string;
  /** Api path template, e.g. `/api/v1/sites/:id`; never a concrete id or query string. */
  path: string;
  /** HTTP status, or a network-error class (`network`, `timeout`, `abort`) when no response. */
  status?: number;
  errorClass?: string;
  durationMs?: number;
  /** The `X-Request-Id` the browser sent. */
  requestId?: string;
  route?: string;
}

export type BrowserTelemetryEvent = BrowserPageLoadEvent | BrowserJsErrorEvent | BrowserFetchErrorEvent;
export interface BrowserTelemetryBatch { events: BrowserTelemetryEvent[] }

export const BROWSER_TELEMETRY_PATH = '/telemetry/browser';

export const BROWSER_TELEMETRY_LIMITS = {
  maxEvents: 50,
  maxBodyBytes: 32 * 1024,
  message: 500,
  name: 100,
  frames: 5,
  frame: 200,
  route: 200,
  path: 200,
  method: 10,
  errorClass: 40,
  requestId: 64,
  tsSkewMs: 10 * 60 * 1000,
  maxCount: 100000,
  maxDurationMs: 3_600_000,
} as const;

/** Server defaults (env-tunable), counted in events. */
export const BROWSER_TELEMETRY_DEFAULTS = {
  perUserRequestsPerMinute: 60,
  perUserPerMinute: 300,
  perOrgPerMinute: 3000,
  perOrgPerDay: 5000,
  globalPerMinute: 6000,
  globalPerDay: 200000,
  pageLoadSampleRate: 0.1,
} as const;

/** Valid ids: lowercase hex of the exact length, not all zeros. */
export const isBrowserTraceId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v) && !/^0+$/.test(v);
export const isBrowserSpanId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{16}$/.test(v) && !/^0+$/.test(v);

/** Logger context of browser telemetry lines: shipped to VictoriaLogs only, never persisted to `app_logs`. */
export const BROWSER_TELEMETRY_LOG_CONTEXT = 'BrowserTelemetry';
