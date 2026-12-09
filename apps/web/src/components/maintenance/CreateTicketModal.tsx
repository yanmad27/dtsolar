'use client';
import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { TechnicianPermission } from '@dt/shared';
import { Button, Can, DatePicker, Input, Modal, Select, Textarea } from '@/core';
import { SiteCombobox, type PickedSite } from './SiteCombobox';
import { useAlerts, useCreateTicket, useTechnicians } from '@/lib/api/hooks';
import { EMPTY_FORM, PRIORITY_OPTIONS, validateCreate, toCreateInput, type CreateForm } from './ticketForm';
import { TechnicianModal } from './TechnicianModal';

/** "+ Tạo phiếu bảo trì": site / alert / technician pickers, priority, due date, checklist template. */
export function CreateTicketModal({ open, onClose, onCreated }: {
  open: boolean; onClose: () => void; onCreated: (ticketId: string) => void;
}) {
  const [f, setF] = useState<CreateForm>(EMPTY_FORM);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addTech, setAddTech] = useState(false);
  const create = useCreateTicket();
  const [site, setSite] = useState<PickedSite | null>(null);
  // Open alerts of the picked site only (server-side filter); none are fetched before a site is chosen.
  const alerts = useAlerts({ siteId: f.siteId || undefined, status: 'mo', page: 1, pageSize: 100 });
  const techs = useTechnicians();
  useEffect(() => { if (open) { setF(EMPTY_FORM); setSite(null); setSubmitted(false); setError(null); create.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof CreateForm>(k: K, v: CreateForm[K]) => setF((s) => ({ ...s, [k]: v }));
  // Only the picked site's alerts, and only once that site's response has arrived (never the previous site's placeholder).
  const alertsReady = !!f.siteId && alerts.isSuccess && !alerts.isPlaceholderData;
  const openAlerts = alertsReady ? (alerts.data?.items ?? []).filter((a) => a.siteId === f.siteId) : [];
  const capped = alertsReady && (alerts.data?.total ?? 0) > (alerts.data?.items.length ?? 0);
  const errors = submitted ? validateCreate(f) : {};

  const pickAlert = (id: string) => {
    const a = openAlerts.find((x) => x.id === id);
    setF((s) => ({ ...s, alertId: id, ...(a ? { priority: a.severity } : {}) }));
  };
  const submit = () => {
    setSubmitted(true);
    if (Object.keys(validateCreate(f)).length) return;
    if (f.alertId && !openAlerts.some((a) => a.id === f.alertId)) { setError('Cảnh báo không thuộc công trình đã chọn'); return; }
    setError(null);
    create.mutate(toCreateInput(f), {
      onSuccess: (t) => { onClose(); onCreated(t.id); },
      onError: (e) => setError(e instanceof Error && e.message ? e.message : 'Không thể tạo phiếu bảo trì'),
    });
  };
  const alertSelected = !!f.alertId;

  return (
    <>
      <Modal open={open} onClose={onClose} title="Tạo phiếu bảo trì"
        footer={<><Button variant="secondary" onClick={onClose}>Hủy</Button><Button disabled={create.isPending} onClick={submit}><Plus size={16} aria-hidden /> Tạo phiếu</Button></>}>
        <div className="space-y-3">
          <SiteCombobox id="tk-site" label="Công trình" required value={site} error={errors.siteId}
            onPick={(s) => { setSite(s); setF((x) => ({ ...x, siteId: s.id, alertId: '' })); }} />
          <Select id="tk-alert" label="Cảnh báo liên quan" hint={capped ? `Chỉ hiển thị ${alerts.data?.items.length} cảnh báo mở gần nhất — mở cảnh báo khác từ trang Cảnh báo.` : 'Nếu đã có phiếu đang mở cho cảnh báo này, phiếu đó sẽ được mở lại.'} placeholder="Không liên kết cảnh báo" value={f.alertId} disabled={!alertsReady}
            options={openAlerts.map((a) => ({ value: a.id, label: `${a.siteName ?? ''} – ${a.title}` }))} onChange={(e) => pickAlert(e.target.value)} />
          <Input id="tk-title" label="Tiêu đề" required={!alertSelected} value={f.title} error={errors.title} maxLength={200}
            hint={alertSelected ? 'Để trống để dùng tiêu đề của cảnh báo' : undefined} onChange={(e) => set('title', e.target.value)} />
          <Textarea id="tk-issue" label="Mô tả sự cố" rows={3} value={f.issue} onChange={(e) => set('issue', e.target.value)} />
          <div className="grid grid-cols-2 gap-3">
            <Select id="tk-priority" label="Mức ưu tiên" placeholder={false} value={f.priority} options={PRIORITY_OPTIONS} onChange={(e) => set('priority', e.target.value as CreateForm['priority'])} />
            <DatePicker id="tk-due" label="Hạn xử lý" value={f.dueDate} error={errors.dueDate} onChange={(v) => set('dueDate', v)} />
          </div>
          <div className="flex items-end gap-2">
            <Select id="tk-assignee" label="Người phụ trách" className="flex-1" placeholder="Chưa phân công" value={f.assigneeId}
              options={(techs.data ?? []).filter((t) => t.isActive).map((t) => ({ value: t.id, label: t.fullName }))} onChange={(e) => set('assigneeId', e.target.value)} />
            <Can permission={TechnicianPermission.WRITE}><Button variant="secondary" onClick={() => setAddTech(true)}><Plus size={16} aria-hidden /> Thêm kỹ thuật viên</Button></Can>
          </div>
          <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={f.useTemplate} onChange={(e) => set('useTemplate', e.target.checked)} /> Dùng checklist mẫu (4 bước xử lý)</label>
          {error && <p role="alert" className="text-xs text-sev-high">{error}</p>}
        </div>
      </Modal>
      <TechnicianModal open={addTech} onClose={() => setAddTech(false)} onCreated={(t) => set('assigneeId', t.id)} />
    </>
  );
}
