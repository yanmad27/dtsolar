'use client';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { BarChart3, Check, Calendar, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import {
  ALERT_SEVERITIES, ALERT_SEVERITY_LABELS, PermissionCode, ALERT_TYPE_LABELS, ALERT_TYPES, AlertPermission, TABLE_PAGE_SIZES,
  type AlertDto, type AlertType, type Severity,
} from '@dt/shared';
import {
  Button, Can, Menu, usePermission, Card, DataTable, DateRangePicker, EmptyState, ErrorState, FilterBar, LoadingSkeleton, PageHeader, Select, StatusBadge, Text, useToast,
  formatNumber, type Column,
} from '@/core';
import { AnalysisBody, AnalysisPanel } from '@/components/alerts/AnalysisPanel';
import { useAlert, useAlertAnalyses, useAlerts, useCreateTicketFromAlert, useDetectSite, useIsDemoOrg, useMarkAlertSeen, useOrgNow, useRunAlertAnalysis, useSites } from '@/lib/api/hooks';
import { AlertTypeCell } from './AlertTypeCell';
import { errorStateProps, toastError, traceIdOf } from '@/lib/api/errors';
import { SiteFilterChip, siteIdParam } from '@/components/SiteFilterChip';
import { SiteNameLink } from '@/components/siteLinks';
import {
  analysisFailure, detectNotice, formatDateTime, initialFilters, isUnchangedRun, maintenanceHref, pickSelected, rangeParams, type AnalysisFailure,
} from './alertsLogic';

const opts = <T extends string>(ids: readonly T[], labels: Record<string, string>) => ids.map((v) => ({ value: v, label: labels[v] ?? v }));

const twoLine = (a: AlertDto) => { const [d, t] = formatDateTime(a.detectedAt).split(' '); return <span className="block leading-[1.21]">{d}<br />{t}</span>; };
const columns: Column<AlertDto>[] = [
  { key: 'detectedAt', header: 'Thời gian', sortable: true, className: 'w-[122px] min-w-[88px] whitespace-nowrap pl-[23px] pr-[24px] text-[13.4px]', cell: twoLine },
  { key: 'siteName', header: 'Công trình', className: 'w-[132px] min-w-[117px] pr-0', cell: (a) => <span title={a.siteName ?? undefined} className="-ml-2.5 block truncate text-[13.4px] font-medium text-black"><SiteNameLink siteId={a.siteId} name={a.siteName} stopPropagation className="hover:underline" /></span> },
  {
    key: 'type', header: 'Loại cảnh báo', className: 'w-[164px] pl-[18px] pr-0 text-[13px]',
    cell: (a) => <AlertTypeCell a={a} />,
  },
  { key: 'severity', header: 'Mức độ', className: 'w-[112px] pl-[31px] pr-0', cell: (a) => <span className="-ml-[25px] inline-block"><StatusBadge kind="severity" value={a.severity} size="chip" /></span> },
];

function AlertsAnalysis({ now }: { now: Date }) {
  const router = useRouter();
  const params = useSearchParams();
  const alertId = params.get('alert') ?? '';
  const { toast } = useToast();
  const demo = useIsDemoOrg();

  const [f, setF] = useState(() => ({ ...initialFilters(now), siteId: siteIdParam(params.get('siteId')) })); // `?siteId=` (project hub) pre-selects the site
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');
  const [pageSize, setPageSize] = useState<number>(TABLE_PAGE_SIZES.alerts.default);
  const [version, setVersion] = useState<{ alertId: string; id: string } | null>(null);
  const [failure, setFailure] = useState<(AnalysisFailure & { alertId: string }) | null>(null);
  const [unchangedFor, setUnchangedFor] = useState('');

  const sites = useSites({ page: 1, pageSize: 100 });
  const list = useAlerts({ siteId: f.siteId, type: f.type as AlertType | '', severity: f.severity as Severity | '', ...rangeParams(f.range), sort: 'detectedAt', order, page: f.page, pageSize });
  const items = list.data?.items ?? [];
  const inList = pickSelected(alertId, items);
  const direct = useAlert(inList || !alertId ? '' : alertId);
  const selected: AlertDto | undefined = inList ?? direct.data;
  const analyses = useAlertAnalyses(selected?.id ?? '');
  const versions = analyses.data?.items ?? [];
  const pickedId = version && version.alertId === selected?.id ? version.id : '';
  const shown = versions.find((v) => v.id === pickedId) ?? versions[0];

  const run = useRunAlertAnalysis();
  const detect = useDetectSite();
  const seen = useMarkAlertSeen();
  const createTicket = useCreateTicketFromAlert();

  // The URL carries both `alert` and `siteId` so a reload or shared link keeps the selection and the site filter.
  const urlFor = (alert: string, site: string) => { const qs = new URLSearchParams(); if (alert) qs.set('alert', alert); if (site) qs.set('siteId', site); const q = qs.toString(); return q ? `/alerts-analysis?${q}` : '/alerts-analysis'; };
  const select = (id: string) => router.replace(urlFor(id, f.siteId));
  const changeSite = (site: string) => { patch({ siteId: site }); router.replace(urlFor(alertId, site)); };
  const patch = (p: Partial<typeof f>) => setF((c) => ({ ...c, page: 1, ...p }));
  const reset = () => setF(initialFilters(now));

  const doDetect = (target: string, onDone?: () => void) =>
    detect.mutate(target, {
      onSuccess: (r) => { const n = detectNotice(r); toast({ title: n.title, description: n.description, tone: n.tone }); onDone?.(); },
      onError: (e) => toastError(toast, e, 'Không chạy được phát hiện'),
    });
  const doAnalyze = (a: AlertDto) => {
    setFailure(null);
    run.mutate(a.id, {
      onSuccess: (r) => {
        setVersion({ alertId: a.id, id: r.id });
        if (isUnchangedRun(r, versions)) { setUnchangedFor(a.id); toast({ title: 'Kết quả không đổi', description: `Phiên bản ${r.version} vẫn là mới nhất.`, tone: 'info' }); }
        else { setUnchangedFor(''); toast({ title: 'Đã tạo phân tích', description: `Phiên bản ${r.version}`, tone: 'success' }); }
      },
      onError: (e) => { setUnchangedFor(''); setFailure({ ...analysisFailure(e), alertId: a.id }); },
    });
  };
  const doTicket = (a: AlertDto) =>
    createTicket.mutate({ alertId: a.id, analysisId: shown?.id }, {
      onSuccess: (t) => router.push(maintenanceHref(t.id)),
      onError: (e) => toastError(toast, e, 'Không tạo được phiếu bảo trì', e instanceof Error ? e.message : undefined),
    });

  const total = list.data?.total ?? 0;
  const active = failure && selected && failure.alertId === selected.id ? failure : null;
  const updated = list.data?.lastDetectionAt;
  const clearSite = () => changeSite('');
  const filters = (
    <>
      {f.siteId && <div className="mb-3"><SiteFilterChip siteId={f.siteId} name={sites.data?.items.find((s) => s.id === f.siteId)?.name} onClear={clearSite} /></div>}
      <FilterBar
        onReset={reset}
        rows={[
          <>
            <div className="w-44"><Select id="f-site" label="Công trình" placeholder="Tất cả công trình" value={f.siteId} onChange={(e) => changeSite(e.target.value)} options={(sites.data?.items ?? []).map((s) => ({ value: s.id, label: s.name }))} /></div>
            <div className="w-44"><Select id="f-type" label="Loại cảnh báo" placeholder="Tất cả loại" value={f.type} onChange={(e) => patch({ type: e.target.value })} options={opts(ALERT_TYPES, ALERT_TYPE_LABELS)} /></div>
            <div className="w-36"><Select id="f-sev" label="Mức độ" placeholder="Tất cả" value={f.severity} onChange={(e) => patch({ severity: e.target.value })} options={opts(ALERT_SEVERITIES, ALERT_SEVERITY_LABELS)} /></div>
          </>,
          <div key="range" className="flex flex-col gap-1">
            <span className="text-sm font-bold text-ink">Thời gian</span>
            <DateRangePicker label="Thời gian" now={now} value={f.range} onChange={(range) => patch({ range })} />
          </div>,
        ]}
      />
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 pb-[15px] pt-3">
        <h2 className="flex items-center gap-2 whitespace-nowrap text-lg font-bold text-ink"><BarChart3 size={20} className="text-brand-600" aria-hidden="true" />Danh sách cảnh báo ({formatNumber(total)})</h2>
        <div className="flex items-center gap-2">
          <Text variant="muted" className="whitespace-nowrap">Cập nhật: {formatDateTime(updated)}</Text>
          <Button variant="ghost" size="sm" aria-label="Làm mới" loading={list.isFetching} onClick={() => void list.refetch()}><RefreshCw size={14} aria-hidden="true" /></Button>
        </div>
      </div>
    </>
  );

  const showPanel = !!selected;
  const canAnalyze = usePermission(AlertPermission.ANALYZE);
  const canWrite = usePermission(AlertPermission.WRITE);
  const detectSiteId = f.siteId || sites.data?.items[0]?.id || '';
  return (
    <div className="-ml-2 -mr-4 space-y-4">
      <PageHeader title="Cảnh báo & phân tích" />
      <div className="grid grid-cols-1 items-stretch gap-3 xl:grid-cols-[563fr_589fr]">
        <div className="flex flex-col [&_table]:table-fixed [&_nav]:justify-start [&_nav]:gap-x-[30px] [&_nav_button]:!px-0 [&_nav]:border-t-0 [&_nav]:pt-[38px] [&_nav]:pl-[25px] [&_nav]:pr-1 [&_nav]:text-[13.4px] [&_nav>div>span:last-child]:ml-6 [&>div]:flex [&>div]:flex-1 [&>div]:flex-col">
        <DataTable
          caption="Danh sách cảnh báo" columns={columns} rows={items} rowKey={(a) => a.id} density="compact" chevron sort={{ key: 'detectedAt', dir: order }} onSortChange={(s) => { setOrder(s?.dir === 'asc' ? 'asc' : s ? 'desc' : 'asc'); setF((c) => ({ ...c, page: 1 })); }} noun="cảnh báo"
          loading={list.isPending} error={list.isError ? 'Không tải được danh sách cảnh báo.' : undefined} errorTraceId={traceIdOf(list.error)} onRetry={() => void list.refetch()}
          emptyTitle="Chưa có cảnh báo." emptyDescription="Không có cảnh báo trong bộ lọc hiện tại." pageSizePosition="after" pageSizeLabel="Số dòng/trang" pageSize={pageSize} total={total} page={f.page} onPageChange={(page) => setF((c) => ({ ...c, page }))}
          pageSizeOptions={TABLE_PAGE_SIZES.alerts.options} onPageSizeChange={(n) => { setPageSize(n); setF((c) => ({ ...c, page: 1 })); }}
          selectedKeys={selected ? [selected.id] : []} onRowClick={(a) => select(a.id)} filters={filters}
        />
        </div>
        <div>
          {!showPanel ? (
            alertId && direct.isError ? <ErrorState message="Không tìm thấy cảnh báo." {...errorStateProps(direct.error)} onRetry={() => router.replace('/alerts-analysis')} />
              : list.isPending || (alertId && direct.isPending) ? <LoadingSkeleton lines={6} />
              : <Card title="Phân tích sự cố" icon={<Sparkles size={18} />}>
                <EmptyState
                  title="Chưa có cảnh báo"
                  description={canWrite ? 'Không có cảnh báo để phân tích. Bấm “Chạy phát hiện” để quét sản lượng công trình.' : 'Không có cảnh báo để phân tích.'}
                  action={canWrite ? (
                    <div className="flex flex-col items-center gap-2">
                      {!f.siteId && sites.isError ? (
                        <>
                          <p role="alert" className="text-sm text-sev-high">Không tải được danh sách công trình.</p>
                          <Button variant="secondary" onClick={() => void sites.refetch()}>Thử lại</Button>
                        </>
                      ) : !f.siteId && !sites.isPending && !detectSiteId ? (
                        <Text variant="muted">Chưa có công trình — thêm công trình trước khi chạy phát hiện.</Text>
                      ) : (
                        <Button loading={detect.isPending || (!f.siteId && sites.isPending)} disabled={!detectSiteId} onClick={() => { if (!detect.isPending) doDetect(detectSiteId); }}>Chạy phát hiện</Button>
                      )}
                      {detect.isPending && <span role="status" className="text-xs text-muted">Đang chạy phát hiện…</span>}
                    </div>
                  ) : undefined}
                />
              </Card>
          ) : (
            <AnalysisPanel
              alert={selected} simulatedBadge={!demo}
              notices={(
                <>
                  {active && (
                    <div role="alert" className="rounded-control border border-sev-medium bg-sev-medium-bg p-3">
                      <Text>{active.message}</Text>
                      {active.conflict && (
                        <Can permission={AlertPermission.WRITE}>
                          <Button size="sm" className="mt-2" loading={detect.isPending} onClick={() => doDetect(selected.siteId, () => setFailure(null))}>Chạy phát hiện lại</Button>
                        </Can>
                      )}
                    </div>
                  )}
                  {versions.length > 1 && (
                    <Select id="f-version" label="Phiên bản phân tích" placeholder={false} value={shown?.id ?? ''} onChange={(e) => setVersion({ alertId: selected.id, id: e.target.value })}
                      options={versions.map((v) => ({ value: v.id, label: `Phiên bản ${v.version} · ${formatDateTime(v.createdAt)}` }))} />
                  )}
                  {unchangedFor === selected.id && <Text variant="muted">Kết quả không đổi: dữ liệu đầu vào giống lần phân tích trước.</Text>}
                </>
              )}
              body={analyses.isPending ? <LoadingSkeleton lines={4} /> : analyses.isError ? <ErrorState message="Không tải được phân tích." {...errorStateProps(analyses.error)} onRetry={() => void analyses.refetch()} /> : shown ? <AnalysisBody a={shown} /> : (
                <EmptyState title="Chưa có phân tích" description="Mở menu ⋮ ở đầu bảng phân tích và chọn “Phân tích” để chạy phân tích nguyên nhân gốc." />
              )}
              headerMenu={(
                <>
                  {(run.isPending || detect.isPending) && (
                    <span role="status" className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-muted">
                      <Loader2 size={14} className="animate-spin" aria-hidden="true" />{run.isPending ? (shown ? 'Đang phân tích lại…' : 'Đang phân tích…') : 'Đang chạy phát hiện…'}
                    </span>
                  )}
                  {(canAnalyze || canWrite) && (
                    <Menu label="Thao tác phân tích" items={[
                      ...(canAnalyze ? [{ key: 'analyze', label: shown ? 'Phân tích lại' : 'Phân tích', disabled: !analyses.isSuccess || run.isPending, onSelect: () => doAnalyze(selected) }] : []),
                      ...(canWrite ? [{ key: 'detect', label: 'Chạy phát hiện', disabled: detect.isPending, onSelect: () => doDetect(selected.siteId) }] : []),
                    ]} />
                  )}
                </>
              )}
              actions={(
                <>
                  <Can permission={PermissionCode.TICKETS_WRITE}>
                    <Button size="md" className="min-w-[206px] justify-center whitespace-nowrap px-4 py-2.5 !text-[17px] !font-bold" loading={createTicket.isPending} disabled={!shown} onClick={() => doTicket(selected)}><Calendar size={20} aria-hidden="true" className="mr-2" />Tạo phiếu bảo trì</Button>
                  </Can>
                  <Can permission={AlertPermission.WRITE}>
                    <Button variant="secondary" size="md" className="min-w-[215px] justify-center whitespace-nowrap !border-brand-700 px-4 py-2.5 !text-[17px] !font-bold" loading={seen.isPending} onClick={() => seen.mutate({ id: selected.id, seen: !selected.seenAt }, { onError: (e) => toastError(toast, e, 'Không cập nhật được') })}>
                      <Check size={20} aria-hidden="true" className="mr-2" />{selected.seenAt ? 'Bỏ đánh dấu đã xem' : 'Đánh dấu đã xem'}
                    </Button>
                  </Can>
                </>
              )}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function Gate() {
  const { now, ready, error, traceId, refetch } = useOrgNow();
  if (ready && now) return <AlertsAnalysis now={now} />;
  return error ? <ErrorState message="Không tải được thông tin tổ chức." traceId={traceId} onRetry={refetch} /> : <LoadingSkeleton lines={6} />;
}

export default function Page() {
  return <Suspense fallback={<LoadingSkeleton lines={6} />}><Gate /></Suspense>;
}
