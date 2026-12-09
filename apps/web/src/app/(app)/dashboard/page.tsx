'use client';
import { Sparkles } from 'lucide-react';
import {
  Badge, Button, Card, ComboChart, DataTable, DonutChart, EmptyState, ErrorState, LinkButton, LoadingSkeleton, PageHeader, StatCard, StatusBadge, Text,
  colors, formatMWp, formatNumber, type Column,
} from '@/core';
import { useAnalysis, useDashboard } from '@/lib/api/hooks';

type Alert = NonNullable<ReturnType<typeof useDashboard>['data']>['recentAlerts'][number];

const alertColumns: Column<Alert>[] = [
  { key: 'plantName', header: 'Công trình', cell: (a) => <LinkButton href={`/alerts-analysis?alert=${encodeURIComponent(a.id)}`} variant="ghost" size="sm">{a.plantName ?? a.plantId}</LinkButton> },
  { key: 'severity', header: 'Mức độ', cell: (a) => <StatusBadge kind="severity" value={a.severity} /> },
  { key: 'description', header: 'Mô tả' },
  { key: 'occurredAt', header: 'Thời gian', cell: (a) => new Date(a.occurredAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' }) },
];

const aiCard = { tone: 'highlight' as const, icon: <Sparkles size={18} />, title: 'Gợi ý phân tích', badge: <Badge tone="success">AI</Badge> };

export default function DashboardPage() {
  const { data, isLoading, error, refetch } = useDashboard();
  const analysis = useAnalysis();
  if (isLoading) return <LoadingSkeleton lines={6} />;
  if (error || !data) return <ErrorState message="Không tải được dữ liệu." onRetry={() => void refetch()} />;
  const { kpis, plantStatus } = data;
  const ai = data.aiSuggestion;
  const empty = kpis.customers === 0 && kpis.plants === 0;
  const production = data.production.map((p) => ({ ...p }));
  const noTelemetry = data.telemetry ? !data.telemetry.hasData : production.length === 0;
  const prevMwh = data.totalEnergyPrevMwh ?? null;
  const energyDelta = prevMwh !== null && prevMwh > 0 ? ((data.totalEnergyMwh - prevMwh) / prevMwh) * 100 : undefined;
  const pie = [
    { name: 'Đang hoạt động', value: plantStatus.hoat_dong, color: colors.brand },
    { name: 'Giảm hiệu suất', value: plantStatus.giam_hieu_suat, color: colors.severity.medium },
    { name: 'Sự cố', value: plantStatus.su_co, color: colors.severity.high },
  ];
  const totalSites = pie.reduce((a, b) => a + b.value, 0);
  return (
    <div className="space-y-4">
      <PageHeader title="Tổng quan doanh nghiệp" actions={data.simulated ? <Badge tone="warning">mô phỏng</Badge> : undefined} />
      {empty && <EmptyState title="Chưa có dữ liệu" description="Hãy thêm khách hàng và công trình." />}
      <div className="grid grid-cols-4 gap-4">
        <StatCard label="Tổng khách hàng" value={formatNumber(kpis.customers)} />
        <StatCard label="Số công trình" value={formatNumber(kpis.plants)} />
        <StatCard label="Công suất quản lý" value={formatMWp(kpis.capacityMwp)} />
        <StatCard label="Sự cố mở" value={formatNumber(kpis.openIncidents)} />
      </div>
      <div className="grid grid-cols-3 gap-4">
        <Card className="col-span-2" title="Sản lượng điện 7 ngày" badge={data.simulated || data.telemetry?.hasData ? <Badge tone="warning">mô phỏng</Badge> : undefined}
          actions={noTelemetry ? undefined : <Text variant="muted">Tổng {formatNumber(data.totalEnergyMwh, 2)} MWh{energyDelta !== undefined ? ` (${energyDelta > 0 ? '+' : ''}${formatNumber(energyDelta, 1)}% so với 7 ngày trước)` : ''} · PR TB {data.prAvgPercent == null ? '—' : `${formatNumber(data.prAvgPercent, 1)}%`}</Text>}>
          {noTelemetry || production.length === 0 ? <EmptyState title="Chưa có dữ liệu sản lượng." description="Dữ liệu sẽ xuất hiện khi công trình có thiết bị và dữ liệu vận hành." /> : (
            <ComboChart data={production} xKey="date" xType="date" shortDate title="Sản lượng và PR" barUnit="MWh" lineUnit="%" height={280}
              bars={[{ key: 'energyMwh', label: 'Sản lượng (MWh)' }]} lines={[{ key: 'prPercent', label: 'Hiệu suất (PR)' }]} />
          )}
        </Card>
        <Card title="Trạng thái công trình">
          {totalSites === 0 ? <EmptyState title="Chưa có công trình." /> : <DonutChart title="Tỷ lệ theo trạng thái" data={pie} height={220} />}
        </Card>
      </div>
      <div className="grid grid-cols-3 gap-4">
        <div className="col-span-2">
          <DataTable caption="Cảnh báo gần đây" columns={alertColumns} rows={data.recentAlerts} rowKey={(a) => a.id} emptyTitle="Chưa có cảnh báo." />
        </div>
        {ai ? (
          <Card {...aiCard}>
            <Text variant="headline">{ai.headline}</Text>
            <Text className="mt-1">{ai.detail}</Text>
            <Text className="mt-2" lead="Khuyến nghị:">{ai.recommendation}</Text>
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
        ) : (
          <Card {...aiCard}><EmptyState title="Chưa có gợi ý" description="AI sẽ phân tích khi công trình có dữ liệu vận hành." /></Card>
        )}
      </div>
    </div>
  );
}
