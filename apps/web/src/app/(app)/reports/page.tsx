'use client';
import { useState } from 'react';
import type { ImpactMetric, ImpactSurveyItem, ImpactUnit } from '@dt/shared';
import { Badge, Card, DataTable, DateRangePicker, EmptyState, ErrorState, LoadingSkeleton, PageHeader, StatCard, addVnDays, formatDate, formatNumber, formatPercent, presetValue, vnDateOf, type Column, type DateRangeValue } from '@/core';
import { useImpactMetrics, useOrgNow } from '@/lib/api/hooks';
import { errorStateProps } from '@/lib/api/errors';

const NO_DATA = 'Chưa có dữ liệu';

/** vi-VN value with its unit; `null` = nothing to compute from. */
function formatImpact(value: number | null, unit: ImpactUnit): string {
  if (value === null) return NO_DATA;
  switch (unit) {
    case 'hour': return `${formatNumber(value, 1)} giờ`;
    case 'vnd': return `${formatNumber(value)} ₫`;
    case 'percent': return formatPercent(value);
    case 'business': return `${formatNumber(value)} doanh nghiệp`;
    default: return formatNumber(value);
  }
}

/** The last day shown for an API period (`to` is exclusive). */
const periodEnd = (m: ImpactMetric) => addVnDays(vnDateOf(new Date(m.period.to)), -1);
const periodText = (m: ImpactMetric) => `${formatDate(vnDateOf(new Date(m.period.from)))} – ${formatDate(periodEnd(m))}`;

interface MetricDef { label: string; metric: ImpactMetric; snapshot?: boolean }

const periodEndOf = (m: ImpactMetric) => formatDate(periodEnd(m));

function MetricCard({ label, metric }: MetricDef) {
  return <StatCard label={label} value={formatImpact(metric.value, metric.unit)} simulated={metric.source !== 'measured'} valueSize={metric.value === null ? 18 : undefined} />;
}

const surveyColumns: Column<ImpactSurveyItem>[] = [
  { key: 'label', header: 'Chỉ tiêu khảo sát' },
  { key: 'value', header: 'Kết quả', align: 'right', cell: (r) => formatImpact(r.value, r.unit) },
  { key: 'sampleSize', header: 'Cỡ mẫu', align: 'right', cell: (r) => (r.sampleSize === null ? '–' : formatNumber(r.sampleSize)) },
  { key: 'source', header: 'Nguồn', cell: (r) => (r.source === 'measured' ? <Badge tone="success">Đã đo</Badge> : <Badge tone="warning">mô phỏng</Badge>) },
];

export default function ReportsPage() {
  const { now, ready, error: nowError, traceId: nowTrace, refetch: refetchNow } = useOrgNow();
  const [picked, setPicked] = useState<DateRangeValue | null>(null);
  const range = picked ?? (now ? presetValue('30d', now) : null);
  // The API takes VN days with an exclusive end; the picker's end day is inclusive.
  const { data, isLoading, isPlaceholderData, error, refetch } = useImpactMetrics(range ? { from: range.from, to: addVnDays(range.to, 1) } : undefined);
  const picker = <DateRangePicker value={range ?? { preset: '30d', from: '', to: '' }} now={now} onChange={(v) => setPicked(v)} />;
  const header = <PageHeader title="Báo cáo tác động" actions={picker} />;
  if (!ready && nowError) return <div className="space-y-4">{header}<ErrorState message="Không tải được thời gian của tổ chức." traceId={nowTrace} onRetry={refetchNow} /></div>;
  if (isLoading || !range) return <div className="space-y-4">{header}<LoadingSkeleton lines={6} /></div>;
  if (error || !data) return <div className="space-y-4">{header}<ErrorState message="Không tải được báo cáo." {...errorStateProps(error)} onRetry={() => void refetch()} /></div>;

  const metrics: MetricDef[] = [
    { label: 'Công trình quản lý', metric: data.sitesManaged, snapshot: true },
    { label: 'Công trình mô phỏng', metric: data.simulatedSites, snapshot: true },
    { label: 'Nền tảng giám sát thay thế', metric: data.platformsReplaced, snapshot: true },
    { label: 'Sự cố phát hiện', metric: data.incidentsDetected },
    { label: 'Phiếu bảo trì hoàn thành', metric: data.ticketsCompleted },
    { label: 'Thời gian xử lý trung bình', metric: data.meanTimeToResolveHours },
    { label: 'Giờ công tiết kiệm', metric: data.staffHoursSaved },
    { label: 'Chi phí tiết kiệm', metric: data.costSavedVnd },
  ];
  const measuredEmpty = [data.sitesManaged, data.incidentsDetected, data.ticketsCompleted].every((m) => !m.value) && !data.simulatedSites.value && data.survey.length === 0;
  return (
    <div className="space-y-4" aria-busy={isPlaceholderData}>
      {header}
      <p className="text-sm text-muted">Kỳ báo cáo: {periodText(data.incidentsDetected)} ({data.period.days} ngày). Số liệu có chip “mô phỏng” là ước tính hoặc dữ liệu mẫu, chưa phải số đo thực.</p>
      {measuredEmpty && <EmptyState title={NO_DATA} description="Hãy thêm công trình và xử lý cảnh báo để thấy số liệu tác động." />}
      <div className={isPlaceholderData ? 'pointer-events-none opacity-50' : undefined}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {metrics.map((m) => <MetricCard key={m.label} {...m} />)}
        </div>
      </div>
      <Card title="Cách tính">
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
          {metrics.filter((m) => m.metric.formula).map((m) => <li key={m.label}>{m.metric.formula}</li>)}
          <li>Công trình quản lý, công trình mô phỏng và nền tảng thay thế là số liệu tại thời điểm {periodEndOf(data.sitesManaged)}; các chỉ số còn lại tính trong kỳ báo cáo.</li>
        </ul>
      </Card>
      <Card title="Khảo sát doanh nghiệp và điểm đau">
        <DataTable columns={surveyColumns} rows={data.survey} rowKey={(r) => r.key} caption="Khảo sát doanh nghiệp và điểm đau" emptyTitle={NO_DATA} emptyDescription="Chưa có dữ liệu khảo sát cho tổ chức này." />
      </Card>
    </div>
  );
}
