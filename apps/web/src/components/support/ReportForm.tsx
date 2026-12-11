'use client';
import { useState } from 'react';
import { SUPPORT_REPORT_DESCRIPTION_MAX, SUPPORT_REPORT_DESCRIPTION_MIN, type CreateSupportReportRequest, type SupportReportDto } from '@dt/shared';
import { getDiagnosticsSnapshot, getSessionId } from '@/lib/diagnostics';
import { useCreateSupportReport, useSupportReportStatus } from '@/lib/api/support-hooks';

export function ReportForm({ route }: { route: string }) {
  const [description, setDescription] = useState('');
  const [title, setTitle] = useState('');
  const [attach, setAttach] = useState(true);
  const [showData, setShowData] = useState(false);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<SupportReportDto | null>(null);
  const create = useCreateSupportReport();
  const report = useSupportReportStatus(submitted);

  const len = description.trim().length;
  const invalid = len < SUPPORT_REPORT_DESCRIPTION_MIN || len > SUPPORT_REPORT_DESCRIPTION_MAX;

  const submit = async () => {
    setTouched(true); setError(null);
    if (invalid) return;
    const body: CreateSupportReportRequest = { description: description.trim(), route, includeDiagnostics: attach };
    if (title.trim()) body.title = title.trim().slice(0, 200);
    if (attach) {
      body.clientEvents = getDiagnosticsSnapshot();
      body.sessionId = getSessionId();
      body.userAgent = navigator.userAgent;
      body.viewport = { w: window.innerWidth, h: window.innerHeight };
    }
    try { setSubmitted(await create.mutateAsync(body)); }
    catch (e) {
      setError((e as { status?: number })?.status === 429
        ? 'Bạn đã gửi quá nhiều báo lỗi. Vui lòng thử lại sau.'
        : 'Chưa gửi được báo lỗi. Nội dung của bạn vẫn được giữ, hãy thử lại.');
    }
  };

  if (report) return <ReportStatus report={report} />;
  return (
    <form className="flex h-full flex-col gap-2 overflow-y-auto p-3 text-sm" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <label className="flex flex-col gap-1">Tiêu đề (không bắt buộc)
        <input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} className="rounded-lg border border-[#eaedf1] px-3 py-2" />
      </label>
      <label className="flex flex-col gap-1">Mô tả lỗi
        <textarea value={description} rows={5} onChange={(e) => setDescription(e.target.value)} aria-invalid={touched && invalid}
          className="rounded-lg border border-[#eaedf1] px-3 py-2" placeholder="Bạn đã làm gì và điều gì xảy ra?" />
      </label>
      {touched && invalid && (
        <p role="alert" className="text-red-600">
          {len < SUPPORT_REPORT_DESCRIPTION_MIN ? `Mô tả cần ít nhất ${SUPPORT_REPORT_DESCRIPTION_MIN} ký tự.` : `Mô tả tối đa ${SUPPORT_REPORT_DESCRIPTION_MAX} ký tự.`}
        </p>
      )}
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} /> Đính kèm dữ liệu chẩn đoán
      </label>
      {attach && (
        <div className="text-xs text-slate-600">
          Nhật ký phiên đã được ẩn thông tin nhạy cảm. <button type="button" className="underline" onClick={() => setShowData((v) => !v)}>Xem dữ liệu sẽ gửi</button>
          {showData && <pre className="mt-1 max-h-32 overflow-auto rounded bg-[#eef2f3] p-2">{JSON.stringify(getDiagnosticsSnapshot(), null, 1)}</pre>}
        </div>
      )}
      {error && <p role="alert" className="text-red-600">{error}</p>}
      <button type="submit" disabled={create.isPending} className="mt-auto rounded-lg bg-[#16a34a] px-3 py-2 font-semibold text-white disabled:opacity-50">
        {create.isPending ? 'Đang gửi…' : error ? 'Thử lại' : 'Gửi báo lỗi'}
      </button>
    </form>
  );
}

export function ReportStatus({ report }: { report: SupportReportDto }) {
  return (
    <div className="space-y-2 p-4 text-sm" role="status">
      {report.status === 'created' && report.issueNumber != null ? (
        <>
          <p className="font-semibold text-[#0a8723]">Đã tạo issue #{report.issueNumber}</p>
          {report.issueUrl && <a href={report.issueUrl} target="_blank" rel="noopener noreferrer" className="text-[#0a8723] underline">Mở issue #{report.issueNumber}</a>}
        </>
      ) : report.status === 'failed' ? (
        <p className="text-red-600">Chưa tạo được issue. Báo lỗi của bạn vẫn được lưu lại để đội ngũ xử lý.{report.statusNote ? ` (${report.statusNote})` : ''}</p>
      ) : (
        <p>Đã ghi nhận, sẽ tạo issue khi hệ thống sẵn sàng.</p>
      )}
    </div>
  );
}
