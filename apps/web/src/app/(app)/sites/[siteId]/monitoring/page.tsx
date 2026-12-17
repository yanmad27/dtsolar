'use client';
import { Suspense, use, useCallback } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CONNECTOR_VENDOR_LABELS, MONITORING_RANGES, type MonitoringRange } from '@dt/shared';
import { DayNavigator, EmptyState, ErrorState, LinkButton, LoadingSkeleton, PageHeader, SegmentedControl, vnDateOf } from '@/core';
import { HttpError } from '@/lib/api/client';
import { useReportMonitoringViewed } from '@/lib/api/onboarding-hooks';
import { useIsDemoOrg, useOrgNow, useSiteDaySummary, useSiteDetail, useSiteDevices, useSiteEvents } from '@/lib/api/hooks';
import { DayCurveCard, DayKpis, DevicesCard, EventsCard, WeatherCard } from '@/components/monitoring/DayView';
import { PeriodNavigator, periodStart } from '@/components/monitoring/PeriodNavigator';
import { PeriodView } from '@/components/monitoring/PeriodView';
import { SiteHeaderCard } from '@/components/monitoring/SiteHeaderCard';
import { RANGE_LABELS, normalizeUrlDate } from './helpers';
import { errorStateProps, traceIdOf } from '@/lib/api/errors';

const FEATURED_DEVICES = 3;
const FEATURED_EVENTS = 4;

export default function SiteMonitoringPage({ params }: { params: Promise<{ siteId: string }> }) {
  return <Suspense fallback={<LoadingSkeleton lines={6} />}><SiteMonitoring params={params} /></Suspense>;
}

/** Mode and date live in the URL (`?range=month&date=2025-01`) so a reload or a shared link restores the view; defaults (day, today) leave the URL clean. */
function useMonitoringQuery(): { range: MonitoringRange; date: string; setRange: (r: MonitoringRange) => void; setDate: (d: string) => void } {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const r = sp.get('range');
  const range = (MONITORING_RANGES as readonly string[]).includes(r ?? '') ? (r as MonitoringRange) : 'day';
  const date = normalizeUrlDate(sp.get('date'), range);
  const write = useCallback((key: 'range' | 'date', value: string, def: string) => {
    const next = new URLSearchParams(sp.toString());
    if (value === def) next.delete(key); else next.set(key, value);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [sp, router, pathname]);
  return { range, date, setRange: (v) => write('range', v, 'day'), setDate: (v) => write('date', v, '') };
}

function SiteMonitoring({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = use(params);
  const { range, date, setRange, setDate } = useMonitoringQuery();
  useReportMonitoringViewed();
  const demo = useIsDemoOrg();
  const orgNow = useOrgNow().now;
  const summary = useSiteDaySummary(siteId, range === 'day' ? date : '');
  const detail = useSiteDetail(siteId);
  const devices = useSiteDevices(siteId, 1, FEATURED_DEVICES);
  const events = useSiteEvents(siteId, range === 'day' ? date : '', 1, FEATURED_EVENTS);

  if (summary.error instanceof HttpError && summary.error.status === 404) {
    return <EmptyState title="Không tìm thấy công trình" description="Công trình không tồn tại hoặc bạn không có quyền truy cập." action={<LinkButton href="/monitoring">Về danh sách giám sát</LinkButton>} />;
  }
  if (summary.isPending) return <LoadingSkeleton lines={6} />;
  if (summary.error || !summary.data) {
    // keep the mode and date controls so the user can pick another period instead of being stuck on a bad date
    return (
      <div className="space-y-5">
        <PageHeader title="Giám sát công trình" actions={(
          <>
            <SegmentedControl label="Khoảng thời gian" value={range} onChange={setRange} options={MONITORING_RANGES.map((r) => ({ value: r, label: RANGE_LABELS[r] }))} />
            {range === 'day'
              ? (date || orgNow) && <DayNavigator value={date || vnDateOf(orgNow!)} today={orgNow ? vnDateOf(orgNow) : undefined} max={orgNow ? vnDateOf(orgNow) : undefined} onChange={setDate} />
              : (date || orgNow) && <PeriodNavigator value={date || vnDateOf(orgNow!)} range={range} today={orgNow ? vnDateOf(orgNow) : undefined} onChange={(v) => setDate(orgNow && periodStart(v, range) === periodStart(vnDateOf(orgNow), range) ? '' : v)} />}
          </>
        )} />
        <ErrorState message="Không tải được dữ liệu giám sát." {...errorStateProps(summary.error)} onRetry={() => void summary.refetch()} />
      </div>
    );
  }

  const d = summary.data;
  const picked = date || d.today;
  const realConnection = d.source ? (d.source.stale ? 'mat_ket_noi' : 'da_ket_noi') : null;
  return (
    <div className="space-y-5">
      <PageHeader
        title="Giám sát công trình"
        actions={(
          <>
            <SegmentedControl label="Khoảng thời gian" value={range} onChange={setRange} options={MONITORING_RANGES.map((r) => ({ value: r, label: RANGE_LABELS[r] }))} />
            {range === 'day'
              ? <DayNavigator value={picked} today={d.today} max={d.today} onChange={(v) => setDate(v === d.today ? '' : v)} />
              : <PeriodNavigator value={picked} range={range} today={d.today} onChange={(v) => setDate(periodStart(v, range) === periodStart(d.today, range) ? '' : v)} />}
          </>
        )}
      />
      <div className="-mt-[5px]">
        <SiteHeaderCard site={d.site} capacityKwp={d.capacityKwp.value} vendors={detail.data?.vendors} connection={realConnection ?? detail.data?.connectionStatus} />
      </div>
      {d.source && <p role="status" className="rounded-lg border border-line bg-white p-3 text-sm">
        <strong>Dữ liệu thật{detail.data?.vendors?.length ? ` · ${detail.data.vendors.map((v) => CONNECTOR_VENDOR_LABELS[v] ?? v).join(', ')}` : ''}</strong> · Nguồn: {d.source.kind === 'bridge' ? 'Bridge dữ liệu thật' : 'API hãng'} · Cập nhật: {d.source.lastSampleAt ? new Date(d.source.lastSampleAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'Chưa có dữ liệu'}{d.source.stale ? ' · Dữ liệu chưa có hoặc đã cũ' : ''}. Chỉ số chưa được hãng cung cấp hiển thị “—”. Sản lượng là bộ đếm ngày gần nhất đã nhận, có thể chưa đủ ngày.
      </p>}
      {!d.source && <p role="status" className="rounded-lg border border-line bg-white p-3 text-sm">
        <strong>Dữ liệu mô phỏng</strong> · Công trình này dùng dữ liệu giám sát mô phỏng cho bản demo, không phải số liệu đo thực từ hãng inverter.
      </p>}
      {range === 'day' ? (
        <>
          <DayKpis d={d} demo={demo} date={picked} />
          <div className="grid grid-cols-[709fr_415fr] gap-[18px]">
            <div className="min-w-0 space-y-5">
              <DayCurveCard d={d} demo={demo} />
              <DevicesCard siteId={siteId} devices={devices.data?.items ?? []} total={devices.data?.total ?? 0} loading={devices.isPending} error={devices.isError} errorTraceId={traceIdOf(devices.error)} onRetry={() => void devices.refetch()} />
            </div>
            <div className="space-y-5">
              <WeatherCard w={d.weather} demo={demo} />
              <EventsCard siteId={siteId} events={events.data?.items ?? []} date={date} loading={events.isPending} error={events.isError} errorTraceId={traceIdOf(events.error)} onRetry={() => void events.refetch()} />
            </div>
          </div>
        </>
      ) : (
        <PeriodView siteId={siteId} range={range} date={date} demo={demo} />
      )}
    </div>
  );
}
