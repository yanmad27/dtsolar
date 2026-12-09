import type { AlertAnalysisDto, AlertDto, AnalysisWindow, DetectResult } from '@dt/shared';
import { formatNumber, formatPercent } from '@/core';
import { HttpError } from '@/lib/api/client';

const UTC7_MS = 7 * 3600_000;
const pad = (n: number) => String(n).padStart(2, '0');

/** dd/MM/yyyy HH:mm in UTC+7 from an ISO instant; invalid/empty → '–'. */
export function formatDateTime(iso: string | null | undefined): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(t)) return '–';
  const d = new Date(t + UTC7_MS);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
export const formatWindow = (w: AnalysisWindow): string => `${formatDateTime(w.start)} – ${formatDateTime(w.end)} ${w.timezone}`;
/** Confidence 0–1 → "86%". */
export const formatConfidence = (c: number): string => `${formatNumber(c * 100, 0)}%`;
/** Coverage 0–100 → "98,5%". */
export const formatCoverage = (pct: number): string => formatPercent(pct, 1);
/** Signed change: "-18,7%" / "+2,0%"; null (baseline 0) → '–'. */
export function formatChange(pct: number | null | undefined): string {
  if (pct == null || Number.isNaN(pct)) return '–';
  return `${pct > 0 ? '+' : ''}${formatNumber(pct, 1)}%`;
}
export const formatMeasure = (v: number, unit: string): string => `${formatNumber(v, 2)} ${unit}`;

/** Target of "Tạo phiếu bảo trì" (D6b enables it); carries the persisted analysis id. */
export const ticketHref = (a: AlertDto, analysisId: string | null | undefined): string =>
  `/maintenance?alertId=${encodeURIComponent(a.id)}${analysisId ? `&analysisId=${encodeURIComponent(analysisId)}` : ''}`;

/** True when a re-run returned a version that already existed ("Kết quả không đổi"). */
export const isUnchangedRun = (result: AlertAnalysisDto, known: AlertAnalysisDto[]): boolean => known.some((a) => a.id === result.id);

export interface AnalysisFailure { conflict: boolean; message: string }
/** 409 (site regenerating / revision changed) offers "Chạy phát hiện lại"; anything else is a plain error. */
export function analysisFailure(e: unknown): AnalysisFailure {
  if (e instanceof HttpError && e.status === 409) return { conflict: true, message: e.message };
  return { conflict: false, message: e instanceof HttpError && e.status === 403 ? 'Bạn không có quyền phân tích cảnh báo.' : 'Không chạy được phân tích. Vui lòng thử lại.' };
}

export interface DetectNotice { tone: 'success' | 'info'; title: string; description?: string }
export function detectNotice(r: DetectResult): DetectNotice {
  if (r.cooldown) return { tone: 'info', title: 'Vừa phát hiện gần đây', description: 'Công trình được đánh giá dưới 30 giây trước, chưa tính lại. Thử lại sau ít phút.' };
  return { tone: 'success', title: 'Đã chạy phát hiện', description: `Tạo mới ${r.created.length} · cập nhật ${r.updated.length} · không đổi ${r.unchanged.length}` };
}

const dayShift = (iso: string, days: number): number => Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000;
/**
 * Date-picker days (yyyy-MM-dd, Vietnam calendar) → API instants: `from` = 00:00 UTC+7 of the start day,
 * `to` (exclusive) = 00:00 UTC+7 of the day after the end day. Empty/invalid input → undefined.
 */
export function vnRangeToInstants(from: string, to: string): { from?: string; to?: string } {
  const ok = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
  return {
    from: ok(from) ? new Date(dayShift(from, 0) - UTC7_MS).toISOString() : undefined,
    to: ok(to) ? new Date(dayShift(to, 1) - UTC7_MS).toISOString() : undefined,
  };
}
