'use client';
import { BarChart3, PieChart, AlertTriangle, Sparkles, TrendingDown, Wrench } from 'lucide-react';
import type { DashboardData } from '@dt/shared';
import { Badge, Button, Card, ComboChart, DataTable, DonutChart, EmptyState, LinkButton, StatusBadge, Text, colors, formatNumber, formatSigned, type Column } from '@/core';
import type { useAnalysis } from '@/lib/api/hooks';
import { cn } from '@/core';

const sim = (on: boolean) => (on ? <Badge tone="warning">mô phỏng</Badge> : undefined);

/** "Tổng sản lượng: 405,8 MWh" with the ▲/▼ percent against the previous window. */
export function ProductionCard({ data, simulated, label }: { data: DashboardData; simulated: boolean; label: string }) {
  const rows = data.production;
  const noData = data.telemetry ? !data.telemetry.hasData : rows.length === 0;
  const delta = data.totalEnergyDeltaPct ?? null;
  const maxE = Math.max(0, ...rows.map((r) => r.energyMwh));
  const minPr = Math.min(100, ...rows.map((r) => r.prPercent));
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
    <Card className="col-span-2" icon={<BarChart3 size={20} />} title={`Sản lượng điện ${rows.length || 7} ngày`} badge={sim(simulated)}>
      {noData || rows.length === 0 ? <EmptyState title="Chưa có dữ liệu sản lượng." description="Dữ liệu sẽ xuất hiện khi công trình có thiết bị và dữ liệu vận hành." /> : (
        <ComboChart data={rows} xKey="date" xType="date" shortDate title="Sản lượng và PR" height={250} header={header}
          barUnit="MWh" lineUnit="%" barAxisTitle="Sản lượng (MWh)" lineAxisTitle="Hiệu suất (PR)" barLabels lineMarkers
          barDomain={[0, Math.max(70, Math.ceil(maxE / 10) * 10)]} lineDomain={[Math.min(70, Math.floor(minPr / 5) * 5), 100]} lineTickCount={7}
          bars={[{ key: 'energyMwh', label: 'Sản lượng (MWh)' }]} lines={[{ key: 'prPercent', label: 'Hiệu suất (PR)' }]} />
      )}
    </Card>
  );
}

const num = (s: string) => Number(s.replace(',', '.'));

export function StatusCard({ data, simulated }: { data: DashboardData; simulated: boolean }) {
  const s = data.plantStatus;
  const L = data.plantStatusLabels;
  const pie = [
    { name: 'Đang hoạt động', value: s.hoat_dong, color: colors.brand },
    { name: 'Giảm hiệu suất', value: s.giam_hieu_suat, color: '#fbbf24' },
    { name: 'Sự cố', value: s.su_co, color: colors.severity.high },
  ];
  const total = pie.reduce((a, b) => a + b.value, 0);
  return (
    <Card icon={<PieChart size={20} />} title="Trạng thái công trình" badge={sim(simulated)}>
      {total === 0 ? <EmptyState title="Chưa có công trình." /> : (
        <DonutChart title="Tỷ lệ theo trạng thái" data={pie} height={220} center={{ value: formatNumber(total), caption: 'công trình' }} segmentLabels legend="right" ring="wide"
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
  { key: 'plantName', header: 'Công trình', cell: (a) => <LinkButton href={`/alerts-analysis?alert=${encodeURIComponent(a.id)}`} variant="ghost" size="sm">{a.plantName ?? a.plantId}</LinkButton> },
  { key: 'severity', header: 'Mức độ', cell: (a) => <StatusBadge kind="severity" value={a.severity} /> },
  { key: 'description', header: 'Mô tả' },
  { key: 'occurredAt', header: 'Thời gian', cell: (a) => when(a.occurredAt) },
];

export function RecentAlerts({ data, simulated }: { data: DashboardData; simulated: boolean }) {
  return (
    <Card className="col-span-2" icon={<AlertTriangle size={20} />} title="Cảnh báo gần đây" badge={sim(simulated)}
      actions={<LinkButton href="/alerts-analysis" variant="ghost" size="sm">Xem tất cả →</LinkButton>}>
      <DataTable caption="Cảnh báo gần đây" columns={columns} rows={data.recentAlerts.slice(0, 4)} rowKey={(a) => a.id} emptyTitle="Chưa có cảnh báo." />
    </Card>
  );
}

export function AiSuggestion({ data, analysis }: { data: DashboardData; analysis: ReturnType<typeof useAnalysis> }) {
  const ai = data.aiSuggestion;
  const head = { tone: 'highlight' as const, icon: <Sparkles size={20} />, title: 'Gợi ý phân tích', badge: <Badge tone="success">AI</Badge> };
  if (!ai) return <Card {...head}><EmptyState title="Chưa có gợi ý" description="AI sẽ phân tích khi công trình có dữ liệu vận hành." /></Card>;
  return (
    <Card {...head}>
      <p className="flex gap-2 font-semibold text-ink"><TrendingDown size={18} className="mt-0.5 shrink-0 text-brand-600" aria-hidden="true" />{ai.headline}</p>
      <Text className="mt-2">{ai.detail}</Text>
      <div className="mt-3 flex gap-2 rounded-lg bg-brand-100/60 p-3 text-sm"><Wrench size={16} className="mt-0.5 shrink-0 text-brand-600" aria-hidden="true" /><Text lead="Khuyến nghị:">{ai.recommendation}</Text></div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" loading={analysis.isPending} onClick={() => analysis.mutate(ai.alertId)}>Phân tích nguyên nhân</Button>
        <LinkButton size="sm" variant="ghost" href={`/alerts-analysis?alert=${encodeURIComponent(ai.alertId)}`}>Xem phân tích chi tiết →</LinkButton>
        {ai.siteId && <LinkButton size="sm" variant="ghost" href={`/sites/${ai.siteId}/monitoring`}>Xem công trình →</LinkButton>}
      </div>
      {analysis.data && (
        <div className="mt-3">
          <Text lead="Nguyên nhân:">{analysis.data.cause} ({analysis.data.confidencePct}%)</Text>
          {analysis.data.recommendedActions.map((r) => <Text key={r}>• {r}</Text>)}
        </div>
      )}
    </Card>
  );
}
