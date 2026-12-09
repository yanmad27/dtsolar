'use client';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { RefreshCw, RotateCcw, Sparkles } from 'lucide-react';
import {
  ALERT_SEVERITIES, ALERT_SEVERITY_LABELS, ALERT_STATUS_LABELS, ALERT_STATUSES, ALERT_TYPE_LABELS, ALERT_TYPES, AlertPermission,
  type AlertAnalysisDto, type AlertDto, type AlertStatus, type AlertType, type Severity,
} from '@dt/shared';
import {
  Badge, Button, Can, Card, DataTable, DatePicker, DetailRow, EmptyState, ErrorState, FilterBar, LoadingSkeleton, PageHeader, Select, SidePanel, StatusBadge, Text, useToast,
  formatNumber, type Column,
} from '@/core';
import { useAlert, useAlertAnalyses, useAlerts, useDetectSite, useMarkAlertSeen, useRunAlertAnalysis, useSites } from '@/lib/api/hooks';
import {
  analysisFailure, detectNotice, formatChange, formatConfidence, formatCoverage, formatDateTime, formatMeasure, formatWindow, isUnchangedRun,
  ticketHref, vnRangeToInstants, type AnalysisFailure,
} from './alertsLogic';

const PAGE_SIZES = [8, 20, 50];
const opts = <T extends string>(ids: readonly T[], labels: Record<string, string>) => ids.map((v) => ({ value: v, label: labels[v] ?? v }));

const columns: Column<AlertDto>[] = [
  { key: 'detectedAt', header: 'Thời gian', cell: (a) => formatDateTime(a.detectedAt) },
  { key: 'siteName', header: 'Công trình', cell: (a) => <span>{a.siteName ?? '–'}{a.deviceCode ? ` · ${a.deviceCode}` : ''}</span> },
  { key: 'type', header: 'Loại cảnh báo', cell: (a) => <span>{ALERT_TYPE_LABELS[a.type]} ({formatChange(a.changePercent)})</span> },
  { key: 'severity', header: 'Mức độ', cell: (a) => <StatusBadge kind="severity" value={a.severity} /> },
  { key: 'status', header: 'Trạng thái', cell: (a) => <span>{ALERT_STATUS_LABELS[a.status]}{a.seenAt ? ' · đã xem' : ''}</span> },
];

function AnalysisBody({ a }: { a: AlertAnalysisDto }) {
  return (
    <div className="space-y-3">
      <Card title="Phân tích nguyên nhân gốc (AI)" badge={<Badge tone="warning">mô phỏng</Badge>} tone="highlight">
        <div className="flex items-start justify-between gap-3">
          <Text><b>Nguyên nhân chính:</b> {a.cause}</Text>
          <div className="text-right"><Text variant="muted">Độ tin cậy</Text><Text variant="headline">{formatConfidence(a.confidence)}</Text></div>
        </div>
        <Text variant="muted" className="mt-2">Cửa sổ phân tích: {formatWindow(a.window)} · độ phủ dữ liệu {formatCoverage(a.coverage.currentPct)} · {a.coverage.baselineDays}/7 ngày nền · {a.analyzerVersion}</Text>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">Bằng chứng</caption>
            <thead><tr className="text-muted">{['Chỉ số', 'Cơ sở (7 ngày)', 'Hiện tại', 'Thay đổi', 'Cửa sổ', 'Độ phủ'].map((h) => <th key={h} className="py-1 pr-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {a.evidence.map((e) => (
                <tr key={e.key} className="border-t border-line align-top">
                  <td className="py-1 pr-2">{e.metric}</td>
                  <td className="py-1 pr-2">{formatMeasure(e.baseline, e.unit)}</td>
                  <td className="py-1 pr-2">{formatMeasure(e.current, e.unit)}</td>
                  <td className="py-1 pr-2">{formatChange(e.changePercent)}</td>
                  <td className="py-1 pr-2">{formatWindow(e.window)}</td>
                  <td className="py-1">{formatCoverage(e.coveragePct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Giải thích ngắn gọn"><Text>{a.explanation}</Text></Card>
      <Card title="Khuyến nghị xử lý">
        <ol className="space-y-1">{a.recommendations.map((r) => <li key={r.step}><Text><b>{r.step}.</b> {r.text}</Text></li>)}</ol>
      </Card>
    </div>
  );
}

function AlertsAnalysis() {
  const router = useRouter();
  const params = useSearchParams();
  const alertId = params.get('alert') ?? '';
  const { toast } = useToast();

  const [siteId, setSiteId] = useState('');
  const [type, setType] = useState<AlertType | ''>('');
  const [severity, setSeverity] = useState<Severity | ''>('');
  const [status, setStatus] = useState<AlertStatus | ''>('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState<{ alertId: string; id: string } | null>(null);
  const [failure, setFailure] = useState<(AnalysisFailure & { alertId: string }) | null>(null);
  const [unchangedFor, setUnchangedFor] = useState('');

  const sites = useSites({ page: 1, pageSize: 100 });
  const list = useAlerts({ siteId, type, severity, status, ...vnRangeToInstants(fromDate, toDate), sort: 'detectedAt', page, pageSize });
  const inList = list.data?.items.find((a) => a.id === alertId);
  const direct = useAlert(inList ? '' : alertId);
  const selected: AlertDto | undefined = inList ?? direct.data;
  const analyses = useAlertAnalyses(selected?.id ?? '');
  const versions = analyses.data?.items ?? [];
  const pickedId = version && version.alertId === selected?.id ? version.id : '';
  const shown = versions.find((v) => v.id === pickedId) ?? versions[0];

  const run = useRunAlertAnalysis();
  const detect = useDetectSite();
  const seen = useMarkAlertSeen();

  const select = (id: string) => router.replace(id ? `/alerts-analysis?alert=${encodeURIComponent(id)}` : '/alerts-analysis');
  const reset = () => { setSiteId(''); setType(''); setSeverity(''); setStatus(''); setFromDate(''); setToDate(''); setPage(1); };
  const filter = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };
  const detectSiteId = siteId || selected?.siteId || '';

  const doDetect = (target: string, onDone?: () => void) =>
    detect.mutate(target, {
      onSuccess: (r) => { const n = detectNotice(r); toast({ title: n.title, description: n.description, tone: n.tone }); onDone?.(); },
      onError: () => toast({ title: 'Không chạy được phát hiện', tone: 'error' }),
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

  const total = list.data?.total ?? 0;
  const active = failure && selected && failure.alertId === selected.id ? failure : null;
  return (
    <div className="space-y-4">
      <PageHeader title="Cảnh báo & phân tích" description="Phát hiện giảm sản lượng và phân tích nguyên nhân gốc dựa trên bằng chứng." actions={<Badge tone="warning">mô phỏng</Badge>} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Text variant="headline">Danh sách cảnh báo ({formatNumber(total)})</Text>
            <div className="flex items-center gap-2">
              <Text variant="muted">Cập nhật: {list.dataUpdatedAt ? formatDateTime(new Date(list.dataUpdatedAt).toISOString()) : '–'}</Text>
              <Button variant="ghost" size="sm" aria-label="Làm mới" loading={list.isFetching} onClick={() => void list.refetch()}><RefreshCw size={14} aria-hidden="true" /></Button>
            </div>
          </div>
          <DataTable
            caption="Danh sách cảnh báo" columns={columns} rows={list.data?.items ?? []} rowKey={(a) => a.id}
            loading={list.isPending} error={list.isError ? 'Không tải được danh sách cảnh báo.' : undefined} onRetry={() => void list.refetch()}
            emptyTitle="Chưa có cảnh báo." emptyDescription="Chọn công trình và bấm “Chạy phát hiện”." pageSize={pageSize} total={total} page={page} onPageChange={setPage}
            onRowClick={(a) => select(a.id)}
            filters={(
              <FilterBar>
                <Select id="f-site" label="Công trình" placeholder="Tất cả công trình" value={siteId} onChange={(e) => filter(setSiteId)(e.target.value)}
                  options={(sites.data?.items ?? []).map((s) => ({ value: s.id, label: s.name }))} />
                <Select id="f-type" label="Loại cảnh báo" placeholder="Tất cả loại" value={type} onChange={(e) => filter(setType)(e.target.value as AlertType | '')} options={opts(ALERT_TYPES, ALERT_TYPE_LABELS)} />
                <Select id="f-sev" label="Mức độ" placeholder="Tất cả" value={severity} onChange={(e) => filter(setSeverity)(e.target.value as Severity | '')} options={opts(ALERT_SEVERITIES, ALERT_SEVERITY_LABELS)} />
                <Select id="f-status" label="Trạng thái" placeholder="Tất cả" value={status} onChange={(e) => filter(setStatus)(e.target.value as AlertStatus | '')} options={opts(ALERT_STATUSES, ALERT_STATUS_LABELS)} />
                <DatePicker id="f-from" label="Từ ngày" value={fromDate} onChange={filter(setFromDate)} />
                <DatePicker id="f-to" label="Đến ngày" value={toDate} onChange={filter(setToDate)} />
                <Button variant="ghost" size="sm" onClick={reset}><RotateCcw size={14} aria-hidden="true" className="mr-1" />Đặt lại bộ lọc</Button>
                <Can permission={AlertPermission.WRITE}>
                  <Button size="sm" loading={detect.isPending} disabled={!detectSiteId} title={detectSiteId ? undefined : 'Chọn công trình để chạy phát hiện'} onClick={() => doDetect(detectSiteId)}>Chạy phát hiện</Button>
                </Can>
              </FilterBar>
            )}
          />
          <div className="flex items-center justify-end gap-2">
            <Select id="f-size" label="Số dòng/trang" placeholder={false} value={String(pageSize)} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }} options={PAGE_SIZES.map((n) => ({ value: String(n), label: String(n) }))} />
          </div>
        </div>
        <div>
          {!alertId ? (
            <Card title="Phân tích sự cố" icon={<Sparkles size={18} />}><EmptyState title="Chọn một cảnh báo" description="Chọn một dòng trong danh sách để xem phân tích." /></Card>
          ) : !selected ? (
            direct.isError ? <ErrorState message="Không tìm thấy cảnh báo." onRetry={() => select('')} /> : <LoadingSkeleton lines={6} />
          ) : (
            <SidePanel title="Phân tích sự cố" subtitle={<><Badge tone="warning">mô phỏng</Badge></>} onClose={() => select('')}>
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <Text variant="headline">{selected.siteName ?? '–'}</Text>
                    <Text>{selected.title}</Text>
                    <Text variant="muted">{formatDateTime(selected.detectedAt)} · {formatChange(selected.changePercent)} so với mức trung bình 7 ngày</Text>
                  </div>
                  <StatusBadge kind="severity" value={selected.severity} />
                </div>
                <Text variant="muted">{selected.description}</Text>
                <DetailRow label="Trạng thái">{ALERT_STATUS_LABELS[selected.status]}{selected.seenAt ? ` · đã xem ${formatDateTime(selected.seenAt)}` : ''}</DetailRow>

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
                {analyses.isPending ? <LoadingSkeleton lines={4} /> : analyses.isError ? <ErrorState message="Không tải được phân tích." onRetry={() => void analyses.refetch()} /> : shown ? <AnalysisBody a={shown} /> : (
                  <EmptyState title="Chưa có phân tích" description="Bấm “Phân tích” để chạy phân tích nguyên nhân gốc." />
                )}

                <div className="flex flex-wrap gap-2">
                  <Can permission={AlertPermission.ANALYZE}>
                    <Button loading={run.isPending} disabled={!analyses.isSuccess} onClick={() => doAnalyze(selected)}>{shown ? 'Phân tích lại' : 'Phân tích'}</Button>
                  </Can>
                  <span title="Có trong bước bảo trì (D6)" data-href={ticketHref(selected, shown?.id)}>
                    <Button variant="secondary" disabled>Tạo phiếu bảo trì</Button>
                  </span>
                  <Can permission={AlertPermission.WRITE}>
                    <Button variant="secondary" loading={seen.isPending} onClick={() => seen.mutate({ id: selected.id, seen: !selected.seenAt }, { onError: () => toast({ title: 'Không cập nhật được', tone: 'error' }) })}>
                      {selected.seenAt ? 'Bỏ đánh dấu đã xem' : 'Đánh dấu đã xem'}
                    </Button>
                  </Can>
                </div>
              </div>
            </SidePanel>
          )}
        </div>
      </div>
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={<LoadingSkeleton lines={6} />}><AlertsAnalysis /></Suspense>;
}
