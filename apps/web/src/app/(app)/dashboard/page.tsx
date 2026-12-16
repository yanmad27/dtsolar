'use client';
import { useState } from 'react';
import { DateRangePicker, EmptyState, ErrorState, LoadingSkeleton, PageHeader, presetValue, toApiRange, type DateRangeValue } from '@/core';
import { AiSuggestion, ProductionCard, RecentAlerts, StatusCard } from '@/components/dashboard/Panels';
import { SuggestionsList } from '@/components/journey/SuggestionsList';
import { KpiRow } from '@/components/dashboard/KpiRow';
import { useAlertAnalyses, useDashboard, useDetectSite, useIsDemoOrg, useOrgNow, useRunAlertAnalysis } from '@/lib/api/hooks';
import { errorStateProps } from '@/lib/api/errors';

export default function DashboardPage() {
  const { now, ready, error: nowError, traceId: nowTrace, refetch: refetchNow } = useOrgNow();
  const [picked, setPicked] = useState<DateRangeValue | null>(null);
  const range = picked ?? (now ? presetValue('7d', now) : null);
  const api = range ? toApiRange(range) : undefined;
  const { data, isLoading, isPlaceholderData, error, refetch } = useDashboard(api);
  const analysis = useRunAlertAnalysis(); // invalidates alerts/alert-analyses/dashboard so /alerts-analysis never shows a stale version
  const detect = useDetectSite();
  const alertId = data?.aiSuggestion?.alertId ?? '';
  const analyses = useAlertAnalyses(alertId);
  const demoOrg = useIsDemoOrg();
  const picker = <DateRangePicker value={range ?? { preset: '7d', from: '', to: '' }} now={now} onChange={(v) => setPicked(v)} />;
  const header = <div className="pl-px pt-px"><PageHeader title="Tổng quan doanh nghiệp" actions={picker} /></div>;
  if (!ready && nowError) return <div className="space-y-4">{header}<ErrorState message="Không tải được thời gian của tổ chức." traceId={nowTrace} onRetry={refetchNow} /></div>;
  if (isLoading || !range) return <div className="space-y-4">{header}<LoadingSkeleton lines={6} /></div>;
  if (error || !data) return <div className="space-y-4">{header}<ErrorState message="Không tải được dữ liệu." {...errorStateProps(error)} onRetry={() => void refetch()} /></div>;
  const simulated = data.simulated && !demoOrg; // R5: the demo org carries one org-level marker instead
  // The comparison label follows the window the data was computed for (not the picker, which may be ahead while loading).
  const days = data.range ? Math.round((Date.parse(data.range.to) - Date.parse(data.range.from)) / 86_400_000) : 0;
  const label = days > 0 ? `so với ${days} ngày trước` : 'so với kỳ trước';
  const empty = data.kpis.customers === 0 && data.kpis.plants === 0;
  return (
    <div className="-mr-1 space-y-4" aria-busy={isPlaceholderData}>
      {header}
      {isPlaceholderData && <p role="status" className="text-sm text-muted">Đang cập nhật…</p>}
      {empty && <EmptyState title="Chưa có dữ liệu" description="Hãy thêm khách hàng và công trình." />}
      <div className={isPlaceholderData ? 'pointer-events-none space-y-4 opacity-50' : 'space-y-4'}>
      <KpiRow data={data} simulated={simulated} label={label} />
      <div className="grid grid-cols-[665fr_465fr] gap-4 pb-1">
        <ProductionCard data={data} simulated={simulated} label={label} />
        <StatusCard data={data} simulated={simulated} />
      </div>
      <div className="grid grid-cols-[679fr_448fr] gap-4">
        <RecentAlerts data={data} simulated={simulated} />
        <AiSuggestion data={data} analysis={analysis} detect={detect} existing={analyses.data?.items[0]} existingLoading={analyses.isLoading} />
      </div>
      <SuggestionsList limit={6} />
      </div>
    </div>
  );
}
