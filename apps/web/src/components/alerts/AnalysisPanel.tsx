'use client';
import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Bot, CalendarDays, ChevronDown, FileText, Info, Network, Sparkles, TrendingDown, Wrench } from 'lucide-react';
import { ALERT_STATUS_LABELS, type AlertAnalysisDto, type AlertDto } from '@dt/shared';
import { SiteNameLink, siteMonitoringHref } from '@/components/siteLinks';
import { Badge, Card, SolarPanelIcon, StatusBadge, Text, formatNumber } from '@/core';
import { formatChange, formatConfidence, formatCoverage, formatDateTime, formatMeasure, formatWindow } from '@/app/(app)/alerts-analysis/alertsLogic';

/** Cause card (green), short explanation (blue) and numbered recommendations (green) of one analysis version. */
export function AnalysisBody({ a }: { a: AlertAnalysisDto }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <Card title="Phân tích nguyên nhân gốc (AI)" icon={<Network size={28} aria-hidden="true" />} tone="green" className="!p-3 !pb-[13px] [&>div:first-child]:!mb-1 [&>div:first-child]:!pb-0">
        <div className="flex items-start justify-between gap-3">
          <div className="rounded-control border border-[#d3e7d5] bg-[#ecfaec] px-3 py-2"><Text className="text-[14px] leading-[1.35]"><b>Nguyên nhân chính:</b> {a.cause}</Text></div>
          <div className="shrink-0 text-center"><Text variant="muted" className="font-bold !text-brand-700">Độ tin cậy</Text><div className="text-[28px] font-bold leading-tight text-brand-700">{formatConfidence(a.confidence)}</div></div>
        </div>
        <div className="mt-2 flex gap-2">
          <FileText size={18} className="mt-0.5 shrink-0 text-muted" aria-hidden="true" />
          <Text className="text-[14px] leading-[1.35]">{a.evidenceSummary}{' '}
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex items-center gap-0.5 whitespace-nowrap text-sm font-medium text-brand-700 hover:underline">
              Xem bằng chứng <ChevronDown size={14} aria-hidden="true" className={open ? 'rotate-180' : undefined} />
            </button>
          </Text>
        </div>
        {open && (
          <div className="mt-2 overflow-x-auto">
            <Text variant="muted">Cửa sổ phân tích: {formatWindow(a.window)} · độ phủ dữ liệu {formatCoverage(a.coverage.currentPct)} · {a.coverage.baselineDays}/7 ngày nền · {a.analyzerVersion}</Text>
            <table className="mt-2 w-full text-left text-xs">
              <caption className="sr-only">Bằng chứng</caption>
              <thead><tr className="text-muted">{['Chỉ số', 'Cơ sở (7 ngày)', 'Hiện tại', 'Thay đổi', 'Độ phủ'].map((h) => <th key={h} className="py-1 pr-2 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {a.evidence.map((e) => (
                  <tr key={e.key} className="border-t border-line align-top">
                    <td className="py-1 pr-2">{e.metric}</td>
                    <td className="py-1 pr-2">{formatMeasure(e.baseline, e.unit)}</td>
                    <td className="py-1 pr-2">{formatMeasure(e.current, e.unit)}</td>
                    <td className="py-1 pr-2">{formatChange(e.changePercent)}</td>
                    <td className="py-1">{formatCoverage(e.coveragePct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Card title="Giải thích ngắn gọn" icon={<Info size={28} aria-hidden="true" />} tone="blue" className="!p-3 !pb-[7px] [&>div:first-child]:!mb-1 [&>div:first-child]:!pb-0"><Text className="pl-[39px] text-[14px] leading-[1.35]">{a.explanation}</Text></Card>
      <Card title="Khuyến nghị xử lý" icon={<Wrench size={28} aria-hidden="true" />} tone="green" className="!p-3 !pt-2 [&>div:first-child]:!mb-1 [&>div:first-child]:!pb-0">
        <ol className="divide-y divide-[#dfeee3] pl-3">
          {a.recommendations.map((r) => (
            <li key={r.step} className="flex items-center gap-3 py-1 first:pt-0 last:pb-0">
              <span className="flex h-[27px] w-[27px] shrink-0 items-center justify-center rounded-full bg-brand-600 text-[14px] font-bold text-white">{r.step}</span>
              <Text className="text-[14px] leading-[1.35]">{r.text}</Text>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}

/** Panel header: icon tile, site, title, severity chip, detection time and change vs the 7-day mean. */
export function AlertSummary({ alert }: { alert: AlertDto }) {
  return (
    <div className="flex items-start gap-3 pb-[9px] pt-[3px]">
      <div className="flex h-[64px] w-[64px] shrink-0 items-center justify-center rounded-card bg-blue-50 text-blue-700"><SolarPanelIcon size={40} /></div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <div><div className="text-[24px] font-bold leading-tight text-ink"><SiteNameLink siteId={alert.siteId} name={alert.siteName} className="hover:underline" />{alert.siteId && <Link href={siteMonitoringHref(alert.siteId)} className="ml-3 align-middle text-[14px] font-medium text-brand-700 hover:underline">Xem giám sát</Link>}</div><div className="mt-1 text-[16px] text-ink">{alert.title}</div></div>
          <StatusBadge kind="severity" value={alert.severity} size="lg" className="px-[18px] py-2 !text-[17px] !font-bold" />
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] text-ink">
          <span className="inline-flex items-center gap-1.5"><CalendarDays size={16} aria-hidden="true" />{formatDateTime(alert.detectedAt)}</span>
          <span className="inline-flex items-center gap-1.5 text-brand-700"><TrendingDown size={16} aria-hidden="true" />{`${alert.changePercent < 0 ? 'Giảm' : 'Tăng'} ${formatNumber(Math.abs(alert.changePercent), 1)}% so với mức trung bình 7 ngày`}</span>
        </div>
      </div>
    </div>
  );
}

export interface AnalysisPanelProps {
  alert: AlertDto;
  /** Rendered between the summary and the analysis (errors, version picker, notices). */
  notices?: ReactNode;
  body: ReactNode;
  /** Action row. */
  actions: ReactNode;
  /** Overflow menu in the header (secondary actions). */
  headerMenu?: ReactNode;
  /** Per-widget "mô phỏng" badge: non-demo orgs only (demo orgs carry the org-level marker). */
  simulatedBadge: boolean;
}
export function AnalysisPanel({ alert, notices, body, actions, headerMenu, simulatedBadge }: AnalysisPanelProps) {
  return (
    <section aria-label="Phân tích sự cố" className="space-y-2.5 rounded-card border border-line bg-surface pb-4 pl-[19px] pr-4 pt-3 shadow-card">
      <div className="-ml-[19px] -mr-4 flex items-center justify-between border-b border-line pl-[19px] pr-4 pb-[13px] pt-0">
        <h2 className="flex items-center gap-3 text-2xl !font-bold text-ink"><Sparkles size={30} className="text-brand-600" aria-hidden="true" />Phân tích sự cố</h2>
        <div className="flex items-center gap-2">
          {simulatedBadge && <Badge tone="warning">mô phỏng</Badge>}
          <Badge size="lg" className="px-[21px] py-2 !text-[15px] !font-bold" tone="success" icon={<Bot size={14} aria-hidden="true" />}>AI hỗ trợ</Badge>
          {headerMenu}
        </div>
      </div>
      <AlertSummary alert={alert} />
      <Text variant="muted" className="sr-only">{ALERT_STATUS_LABELS[alert.status]}</Text>
      {notices}
      {body}
      <div data-testid="analysis-actions" className="flex flex-wrap items-center gap-x-[18px] gap-y-2 pt-4">{actions}</div>
    </section>
  );
}
