import type { BugSummary, ClientEvent, LogEntryDto } from '@dt/shared';
import { neutralizeText, redactString } from '@dt/shared';
import type { BugBundle } from './bug-summarizer';

export const SUMMARY_LIMITS = { title: 120, step: 200, field: 300, steps: 10 } as const;
const SEVERITIES = ['cao', 'trung_binh', 'thap'] as const;

/** JSON schema sent to the model (output_config.format). */
export const BUG_SUMMARY_JSON_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    steps: { type: 'array', items: { type: 'string' } },
    expected: { type: 'string' },
    actual: { type: 'string' },
    suspectedArea: { type: 'string' },
    severity: { type: 'string', enum: [...SEVERITIES] },
  },
  required: ['title', 'steps', 'expected', 'actual', 'suspectedArea', 'severity'],
  additionalProperties: false,
} as const;

/** Defuses autolinks and cross-references so rendered markdown cannot link out or ping issues: `://`, `www.`, `GH-1`, `owner/repo#1`. */
export function neutralizeLinks(s: string): string {
  const ZW = '\u200b';
  return s
    .replace(/:\/\//g, `:/${ZW}/`)
    .replace(/\bwww\./gi, `www${ZW}.`)
    .replace(/\bGH-(\d)/gi, `GH${ZW}-$1`)
    .replace(/([\w.-]+\/[\w.-]+)#(\d)/g, `$1#${ZW}$2`)
    .replace(/\]\(/g, `]${ZW}(`);
}

/** Single-line, neutralised (@mentions/#123/HTML comments), markdown-escaped and truncated. */
export function cleanText(v: string, max: number): string {
  const one = v.replace(/\s+/g, ' ').trim();
  const safe = neutralizeLinks(neutralizeText(redactString(one, { pii: true, maxLen: max * 2 }))).replace(/[<>|`[\]]/g, (c) => `\\${c}`);
  return safe.length > max ? `${safe.slice(0, max - 1)}…` : safe;
}

/** Validates untrusted model JSON. Returns null when the shape is wrong (caller falls back to the template). */
export function validateBugSummary(raw: unknown): BugSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const str = (k: string): string | null => (typeof o[k] === 'string' && (o[k] as string).trim() ? (o[k] as string) : null);
  const title = str('title'), expected = str('expected'), actual = str('actual'), suspectedArea = str('suspectedArea');
  if (!title || !expected || !actual || !suspectedArea) return null;
  if (!Array.isArray(o.steps) || o.steps.some((s) => typeof s !== 'string')) return null;
  if (!(SEVERITIES as readonly unknown[]).includes(o.severity)) return null;
  return {
    title: cleanText(title, SUMMARY_LIMITS.title),
    steps: (o.steps as string[]).slice(0, SUMMARY_LIMITS.steps).map((s) => cleanText(s, SUMMARY_LIMITS.step)).filter(Boolean),
    expected: cleanText(expected, SUMMARY_LIMITS.field),
    actual: cleanText(actual, SUMMARY_LIMITS.field),
    suspectedArea: cleanText(suspectedArea, SUMMARY_LIMITS.field),
    severity: o.severity as BugSummary['severity'],
    source: 'ai',
  };
}

const AREA_BY_ROUTE: [RegExp, string][] = [
  [/monitoring|sites/, 'Giám sát'], [/alert/, 'Cảnh báo'], [/maintenance|ticket/, 'Bảo trì'], [/customer/, 'Khách hàng'],
  [/project/, 'Công trình'], [/report/, 'Báo cáo'], [/settings/, 'Cài đặt'], [/dashboard/, 'Tổng quan'], [/login|signup/, 'Đăng nhập'],
];

/** Deterministic summary from the bundle; used with no key or when the model output is unusable. */
export function templateSummary(b: BugBundle): BugSummary {
  const desc = cleanText(b.description, 1000);
  const events = b.clientEvents ?? [];
  const routes = events.filter((e): e is Extract<ClientEvent, { type: 'route' }> => e.type === 'route').map((e) => e.path);
  const failedNet = events.find((e): e is Extract<ClientEvent, { type: 'net' }> => e.type === 'net' && (e.status >= 400 || !!e.error));
  const serverErr = (b.serverTrace ?? []).find((l: LogEntryDto) => l.level === 'error' || (l.status ?? 0) >= 500);
  const route = b.route ?? routes[routes.length - 1] ?? '';
  const area = AREA_BY_ROUTE.find(([re]) => re.test(route))?.[1] ?? 'Chưa xác định';
  const hasError = !!failedNet || !!serverErr || events.some((e) => e.type === 'error' || e.type === 'rejection');
  const steps = routes.slice(-5).map((p) => `Mở ${cleanText(p, 100)}`);
  if (route && !steps.length) steps.push(`Mở ${cleanText(route, 100)}`);
  steps.push('Thực hiện thao tác như mô tả của người dùng');
  const actual = failedNet
    ? `${failedNet.method} ${cleanText(failedNet.path, 120)} trả về ${failedNet.status || failedNet.error || 'lỗi'}. ${desc}`
    : desc;
  return {
    title: cleanText(desc.split(/[.!?\n]/)[0] || 'Báo lỗi từ người dùng', SUMMARY_LIMITS.title),
    steps: steps.slice(0, SUMMARY_LIMITS.steps).map((s) => cleanText(s, SUMMARY_LIMITS.step)),
    expected: 'Chức năng hoạt động bình thường',
    actual: cleanText(actual, SUMMARY_LIMITS.field),
    suspectedArea: cleanText(area, SUMMARY_LIMITS.field),
    severity: serverErr || hasError ? 'trung_binh' : 'thap',
    source: 'template',
  };
}
