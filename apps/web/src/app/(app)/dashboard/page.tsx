'use client';
import { useRouter } from 'next/navigation';
import { Sparkles } from 'lucide-react';
import {
  Badge, BarChart, Button, Card, DataTable, DonutChart, EmptyState, ErrorState, LineChart, LoadingSkeleton, PageHeader, StatCard, StatusBadge,
  formatMWp, formatNumber, type Column,
} from '@/core';
import { useAnalysis, useDashboard } from '@/lib/api/hooks';

type Alert = NonNullable<ReturnType<typeof useDashboard>['data']>['recentAlerts'][number];

const alertColumns: Column<Alert>[] = [
  { key: 'plantName', header: 'Công trình' },
  { key: 'severity', header: 'Mức độ', cell: (a) => <StatusBadge kind="severity" value={a.severity} /> },
  { key: 'description', header: 'Mô tả' },
  { key: 'occurredAt', header: 'Thời gian', cell: (a) => new Date(a.occurredAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' }) },
];

const aiTitle = <span className="flex items-center gap-2"><Sparkles size={18} /> Gợi ý phân tích <Badge tone="success">AI</Badge></span>;

export default function DashboardPage() {
  const router = useRouter();
  const { data, isLoading, error, refetch } = useDashboard();
  const analysis = useAnalysis();
  if (isLoading) return <LoadingSkeleton lines={6} />;
  if (error || !data) return <ErrorState message="Không tải được dữ liệu." onRetry={() => void refetch()} />;
  const { kpis, plantStatus } = data;
  const ai = data.aiSuggestion;
  const empty = kpis.customers === 0 && kpis.plants === 0;
  const production = data.production.map((p) => ({ ...p }));
  const pie = [
    { name: 'Đang hoạt động', value: plantStatus.hoat_dong, color: '#16a34a' },
    { name: 'Giảm hiệu suất', value: plantStatus.giam_hieu_suat, color: '#fbbf24' },
    { name: 'Sự cố', value: plantStatus.su_co, color: '#ef4444' },
  ];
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
        <Card className="col-span-2" title={`Sản lượng điện 7 ngày — tổng ${formatNumber(data.totalEnergyMwh)} MWh`}>
          {production.length === 0 ? <EmptyState title="Chưa có dữ liệu sản lượng." /> : (
            <div className="space-y-2">
              <BarChart data={production} xKey="date" xType="date" title="Sản lượng điện 7 ngày" series={[{ key: 'energyMwh', label: 'Sản lượng (MWh)', color: '#86efac' }]} unit="MWh" height={160} />
              <LineChart data={production} xKey="date" xType="date" title="Hiệu suất PR 7 ngày" series={[{ key: 'prPercent', label: 'Hiệu suất (PR)' }]} unit="%" height={120} />
            </div>
          )}
        </Card>
        <Card title="Trạng thái công trình"><DonutChart data={pie} height={220} /></Card>
      </div>
      <div className="grid grid-cols-3 gap-4">
        <div className="col-span-2">
          <DataTable caption="Cảnh báo gần đây" columns={alertColumns} rows={data.recentAlerts} rowKey={(a) => a.id} emptyTitle="Chưa có cảnh báo." />
        </div>
        {ai ? (
          <Card title={aiTitle}>
            <p><b>{ai.headline}</b></p>
            <p className="mt-1 text-sm">{ai.detail}</p>
            <p className="mt-2 text-sm"><b>Khuyến nghị:</b> {ai.recommendation}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" loading={analysis.isPending} onClick={() => analysis.mutate(ai.alertId)}>Phân tích nguyên nhân</Button>
              {ai.siteId && <Button size="sm" variant="ghost" onClick={() => router.push(`/sites/${ai.siteId}/monitoring`)}>Xem công trình →</Button>}
            </div>
            {analysis.data && (
              <div className="mt-3 text-sm">
                <p><b>Nguyên nhân:</b> {analysis.data.cause} ({analysis.data.confidencePct}%)</p>
                {analysis.data.recommendedActions.map((r) => <p key={r}>• {r}</p>)}
              </div>
            )}
          </Card>
        ) : (
          <Card title={aiTitle}><EmptyState title="Chưa có gợi ý" description="AI sẽ phân tích khi công trình có dữ liệu vận hành." /></Card>
        )}
      </div>
    </div>
  );
}
