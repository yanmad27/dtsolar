'use client';
import { use, useState } from 'react';
import { MONITORING_RANGES, type MonitoringRange } from '@dt/shared';
import { DayNavigator, EmptyState, ErrorState, LinkButton, LoadingSkeleton, PageHeader, SegmentedControl } from '@/core';
import { HttpError } from '@/lib/api/client';
import { useSiteDaySummary, useSiteDetail, useSiteDevices, useSiteEvents } from '@/lib/api/hooks';
import { DayCurveCard, DayKpis, DevicesCard, EventsCard, WeatherCard } from '@/components/monitoring/DayView';
import { PeriodView } from '@/components/monitoring/PeriodView';
import { SiteHeaderCard } from '@/components/monitoring/SiteHeaderCard';
import { useIsDemoOrg } from '@/components/monitoring/demo';
import { DateField } from './DateField';
import { RANGE_LABELS } from './helpers';

const FEATURED_DEVICES = 3;
const FEATURED_EVENTS = 4;

export default function SiteMonitoringPage({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = use(params);
  const [range, setRange] = useState<MonitoringRange>('day');
  const [date, setDate] = useState('');
  const demo = useIsDemoOrg();
  const summary = useSiteDaySummary(siteId, range === 'day' ? date : '');
  const detail = useSiteDetail(siteId);
  const devices = useSiteDevices(siteId, 1, FEATURED_DEVICES);
  const events = useSiteEvents(siteId, range === 'day' ? date : '', 1, FEATURED_EVENTS);

  if (summary.error instanceof HttpError && summary.error.status === 404) {
    return <EmptyState title="Không tìm thấy công trình" description="Công trình không tồn tại hoặc bạn không có quyền truy cập." action={<LinkButton href="/monitoring">Về danh sách giám sát</LinkButton>} />;
  }
  if (summary.isPending) return <LoadingSkeleton lines={6} />;
  if (summary.error || !summary.data) return <ErrorState message="Không tải được dữ liệu giám sát." onRetry={() => void summary.refetch()} />;

  const d = summary.data;
  const picked = date || d.today;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Giám sát công trình"
        actions={(
          <>
            <SegmentedControl label="Khoảng thời gian" value={range} onChange={setRange} options={MONITORING_RANGES.map((r) => ({ value: r, label: RANGE_LABELS[r] }))} />
            {range === 'day'
              ? <DayNavigator value={picked} today={d.today} max={d.today} onChange={(v) => setDate(v === d.today ? '' : v)} />
              : <DateField committed={picked} range={range} onCommit={setDate} />}
          </>
        )}
      />
      <SiteHeaderCard site={d.site} capacityKwp={d.capacityKwp.value} connection={detail.data?.connectionStatus} />
      {range === 'day' ? (
        <>
          <DayKpis d={d} demo={demo} />
          <div className="grid grid-cols-[708fr_422fr] gap-4">
            <div className="min-w-0 space-y-4">
              <DayCurveCard d={d} demo={demo} />
              <DevicesCard siteId={siteId} devices={devices.data?.items ?? []} total={devices.data?.total ?? 0} loading={devices.isPending} error={devices.isError} onRetry={() => void devices.refetch()} />
            </div>
            <div className="space-y-4">
              <WeatherCard w={d.weather} demo={demo} />
              <EventsCard siteId={siteId} events={events.data?.items ?? []} date={date} loading={events.isPending} error={events.isError} onRetry={() => void events.refetch()} />
            </div>
          </div>
        </>
      ) : (
        <PeriodView siteId={siteId} range={range} date={date} demo={demo} />
      )}
    </div>
  );
}
