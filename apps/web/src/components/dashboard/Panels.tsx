'use client';
import Link from 'next/link';
import { BarChart3, PieChart, AlertTriangle, Sparkles, TrendingUp, Wrench } from 'lucide-react';
import type { AlertAnalysisDto, DashboardData } from '@dt/shared';
import { Badge, Button, SolarPanelIcon, Card, ComboChart, DataTable, DonutChart, EmptyState, LinkButton, StatusBadge, Text, formatNumber, formatSigned, type Column } from '@/core';
import { HttpError } from '@/lib/api/client';
import type { useDetectSite, useRunAlertAnalysis } from '@/lib/api/hooks';
import { cn } from '@/core';
import { projectHref } from '@/components/siteLinks';

const sim = (on: boolean) => (on ? <Badge tone="warning">mô phỏng</Badge> : undefined);

/** "Tổng sản lượng: 405,8 MWh" with the ▲/▼ percent against the previous window. */
export function ProductionCard({ data, simulated, label }: { data: DashboardData; simulated: boolean; label: string }) {
  const rows = data.production;
  // The current day is still in progress: its PR (energy so far / irradiation so far) is unrepresentative (dips at sunrise) and reads like an incident,
  // so the PR line stops at the last complete day. Authored (demo) series are design values and stay as they are (#158).
  const chartRows: { date: string; energyMwh: number; prPercent: number | null }[] = rows.map((r) => (r.date === data.today && !data.authored?.production ? { ...r, prPercent: null } : r));
  const noData = data.telemetry ? !data.telemetry.hasData : rows.length === 0;
  const delta = data.totalEnergyDeltaPct ?? null;
  const maxE = Math.max(0, ...rows.map((r) => r.energyMwh));
  const minPr = Math.min(100, ...rows.flatMap((r) => (r.prPercent === null || (r.date === data.today && !data.authored?.production) ? [] : [r.prPercent])));
  const header = (
    <div className="text-right text-sm">
      <p>Tổng sản lượng: <b>{formatNumber(data.totalEnergyMwh, 1)} MWh</b></p>
      {delta !== null && (
        <p className={cn('text-xs', delta < 0 ? 'text-sev-high' : 'text-brand-700')} data-delta={delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat'}>
          <b>{delta !== 0 && <span aria-hidden="true" className="text-[0.65rem]">{delta > 0 ? '▲' : '▼'} </span>}{formatSigned(delta, 1)}%</b> <span className="text-muted">{label}</span>
        </p>
      )}
    </div>
  );
  return (
    <Card icon={<BarChart3 size={22} />} title={`Sản lượng điện ${rows.length || 7} ngày`} badge={sim(simulated)} actions={noData || rows.length === 0 ? undefined : header}>
      {noData || rows.length === 0 ? <EmptyState title="Chưa có dữ liệu sản lượng." description="Dữ liệu sẽ xuất hiện khi công trình có thiết bị và dữ liệu vận hành." /> : (
        <ComboChart data={chartRows} xKey="date" xType="date" shortDate title="" ariaLabel={`Sản lượng điện ${rows.length || 7} ngày`} barGradient barGradientColors={BAR_GRADIENT} barLabelColor="#000" barCategoryGap="19%" barLabelSize={14} barLabelWeight={700} {...DESIGN_AXES} lineWidth={2.5} markerRadius={4.5} height={235}
          barUnit="MWh" lineUnit="%" barAxisTitle="Sản lượng (MWh)" lineAxisTitle="Hiệu suất (PR)" barLabels lineMarkers
          barDomain={[0, Math.max(70, Math.ceil(maxE / 10) * 10)]} lineDomain={[Math.min(70, Math.floor(minPr / 5) * 5), 100]} lineTickCount={7} barTickCount={8} yTickInterval={0}
          bars={[{ key: 'energyMwh', label: 'Sản lượng (MWh)' }]} lines={[{ key: 'prPercent', label: 'Hiệu suất (PR)' }]} />
      )}
    </Card>
  );
}

/** Design 07 sampled fills (chart fills are not text-bearing; decision 5 does not apply). */
const BAR_GRADIENT = ['#88df7d', '#82e07b', '#a9ee94'];
const DESIGN_AXES = { tickSize: 14, tickColor: '#1f2430', tickLines: false, tickMargin: 7, axisColor: '#c3c7cb', gridStyle: 'solid', gridColor: '#eef0f3', axisTitleSize: 14, axisTitleColor: '#1f2430', yAxisWidth: 68, yAxisWidthRight: 82, legendColor: '#1f2430', legendSize: 15 } as const;

const num = (s: string) => Number(s.replace(',', '.'));

export function StatusCard({ data, simulated }: { data: DashboardData; simulated: boolean }) {
  const s = data.plantStatus;
  const L = data.plantStatusLabels;
  const pie = [
    { name: 'Đang hoạt động', value: s.hoat_dong, color: '#05953c', legendColor: '#329634' },
    { name: 'Giảm hiệu suất', value: s.giam_hieu_suat, color: '#fdc138', legendColor: '#fdbf37' },
    { name: 'Sự cố', value: s.su_co, color: '#ed4247', legendColor: '#e64b51' },
  ];
  const total = pie.reduce((a, b) => a + b.value, 0);
  return (
    <Card icon={<PieChart size={22} />} title="Trạng thái công trình" badge={sim(simulated)}>
      {total === 0 ? <EmptyState title="Chưa có công trình." /> : (
        <DonutChart title="" ariaLabel="Trạng thái công trình" ringRadii={[55, 100]} fromTop segmentStroke="none" legendSwatchSize={22} segmentLabelSize={13} textColor="#000" legendNameSize={14.5} legendNameWeight={700} legendValueSize={14.5} legendLayout={{ gap: 16, itemGap: 22, offsetY: -8 }} data={pie} height={232} center={{ value: formatNumber(total), caption: 'công trình' }} segmentLabels legend="right" ring="wide"
          percents={L && data.authored?.plantStatusLabels ? [num(L.hoat_dong), num(L.giam_hieu_suat), num(L.su_co)] : undefined} />
      )}
    </Card>
  );
}

type Alert = DashboardData['recentAlerts'][number];
const when = (iso: string) => {
  const d = new Date(iso);
  const f = (o: Intl.DateTimeFormatOptions) => d.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false, ...o });
  return <span className="block leading-snug">{f({ day: '2-digit', month: '2-digit', year: 'numeric' })}<br />{f({ hour: '2-digit', minute: '2-digit' })}</span>;
};
const columns: Column<Alert>[] = [
  { key: 'plantName', header: 'Công trình', className: 'h-[53px] w-[140px] min-[1420px]:w-[200px] !py-1.5 !pl-[22px] !pr-1', cell: (a) => <Link href={`/alerts-analysis?alert=${encodeURIComponent(a.id)}`} title={a.plantName ?? a.plantId} className="flex items-center gap-2 font-bold text-ink hover:underline"><span className="shrink-0 text-muted" aria-hidden="true"><SolarPanelIcon size={20} /></span><span className="min-w-0 truncate">{a.plantName ?? a.plantId}</span></Link> },
  { key: 'severity', header: 'Mức độ', className: 'w-[110px] !py-1.5 !pr-1', cell: (a) => <StatusBadge kind="severity" value={a.severity} size="chip" /> },
  { key: 'description', header: 'Mô tả', className: 'min-w-0 !py-1.5', cell: (a) => <span className="line-clamp-2 break-words" title={a.description}>{a.description}</span> },
  { key: 'occurredAt', header: 'Thời gian', className: 'w-[107px] whitespace-nowrap !py-1.5', cell: (a) => when(a.occurredAt) },
];

export function RecentAlerts({ data, simulated }: { data: DashboardData; simulated: boolean }) {
  return (
    <Card className="!pt-2.5" icon={<AlertTriangle size={22} />} title="Cảnh báo gần đây" badge={sim(simulated)}
      actions={<LinkButton href="/alerts-analysis" variant="ghost" size="sm" className="!h-6 !min-h-0 !py-0 !text-[15px] !text-[#001343]">Xem tất cả →</LinkButton>}>
      <div className="-mx-5 -mb-5 overflow-hidden rounded-b-[14px] [&_table]:table-fixed [&_table]:min-w-[440px] [&_thead_th]:!h-[36px] [&_thead_th]:!py-0 [&>div]:rounded-none [&>div]:border-0 [&>div]:shadow-none">
        <DataTable caption="Cảnh báo gần đây" columns={columns} rows={data.recentAlerts.slice(0, 4)} rowKey={(a) => a.id} emptyTitle="Chưa có cảnh báo." />
      </div>
    </Card>
  );
}

/** Vietnamese failure text for the card; 409 (simulated data regenerated / regenerating) is recoverable by re-running detection. */
export function analysisCardError(e: unknown): { conflict: boolean; message: string } {
  if (e instanceof HttpError && e.status === 409) return { conflict: true, message: e.message };
  return { conflict: false, message: e instanceof HttpError && e.status === 403 ? 'Bạn không có quyền phân tích cảnh báo.' : 'Không chạy được phân tích. Vui lòng thử lại.' };
}

export function AiSuggestion({ data, analysis, detect, existing, existingLoading }: { data: DashboardData; analysis: ReturnType<typeof useRunAlertAnalysis>; detect?: ReturnType<typeof useDetectSite>; existing?: AlertAnalysisDto; existingLoading?: boolean }) {
  const ai = data.aiSuggestion;
  const shown = analysis.data && !analysis.isError && analysis.data.alertId === ai?.alertId ? analysis.data : existing; // latest analysis; a POST only on first run or explicit re-run
  const head = { tone: 'highlight' as const, icon: <Sparkles size={27} fill="currentColor" />, title: 'Gợi ý phân tích', badge: <Badge tone="success" size="chip" dark>AI</Badge>, className: '!px-[23px] !pb-[23px] !pt-[10px]' };
  if (!ai) return <Card {...head}><EmptyState title="Chưa có gợi ý" description="AI sẽ phân tích khi công trình có dữ liệu vận hành." /></Card>;
  return (
    <Card {...head}>
      <p className="flex gap-2 text-[16.8px] font-bold text-ink"><TrendingUp size={22} strokeWidth={2.5} className="mt-0.5 shrink-0 text-brand-600" aria-hidden="true" />{ai.headline}</p>
      <Text className="mt-3 !text-[15px] leading-relaxed">{ai.detail}</Text>
      <div className="mt-3 flex gap-2 rounded-lg bg-brand-100 p-3.5 text-[15px]"><Wrench size={20} className="mt-0.5 shrink-0 text-brand-600" aria-hidden="true" /><Text lead="Khuyến nghị:" className="!text-[15px]">{ai.recommendation}</Text></div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" loading={analysis.isPending || (existingLoading && !shown)} onClick={() => analysis.mutate(ai.alertId)}>{shown ? 'Phân tích lại' : 'Phân tích nguyên nhân'}</Button>
        <LinkButton size="sm" variant="ghost" href={`/alerts-analysis?alert=${encodeURIComponent(ai.alertId)}`}>Xem phân tích chi tiết →</LinkButton>
        {ai.siteId && <LinkButton size="sm" variant="ghost" href={projectHref(ai.siteId)}>Xem công trình →</LinkButton>}
      </div>
      {analysis.isError && (() => {
        const f = analysisCardError(analysis.error);
        const siteId = ai.siteId;
        return (
          <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-[15px] text-red-800">
            <p>{f.message}</p>
            {f.conflict && siteId && detect && (
              <Button size="sm" className="mt-2" loading={detect.isPending}
                onClick={() => detect.mutate(siteId, { onSuccess: () => analysis.mutate(ai.alertId) })}>Chạy phát hiện lại</Button>
            )}
            {detect?.isError && <p className="mt-2">Không chạy được phát hiện. Vui lòng thử lại.</p>}
          </div>
        );
      })()}
      {shown && (
        <div className="mt-3">
          <Text lead="Nguyên nhân:">{shown.cause} ({shown.confidencePct}%)</Text>
          {shown.recommendedActions.map((r) => <Text key={r}>• {r}</Text>)}
        </div>
      )}
    </Card>
  );
}
