'use client';
import { useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { TechnicianPermission } from '@dt/shared';
import { Button, Can, DatePicker, Input, Modal, Select, Textarea } from '@/core';
import { useAlerts, useCreateTicket, useSites, useTechnicians } from '@/lib/api/hooks';
import { EMPTY_FORM, PRIORITY_OPTIONS, validateCreate, toCreateInput, type CreateForm } from './ticketForm';
import { TechnicianModal } from './TechnicianModal';

/** "+ Tạo phiếu bảo trì": site / alert / technician pickers, priority, due date, checklist template. */
export function CreateTicketModal({ open, onClose, today, initialAlertId, onCreated }: {
  open: boolean; onClose: () => void; today: string | null; initialAlertId?: string; onCreated: (ticketId: string) => void;
}) {
  const [f, setF] = useState<CreateForm>(EMPTY_FORM);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addTech, setAddTech] = useState(false);
  const create = useCreateTicket();
  const sites = useSites({ page: 1, pageSize: 100 });
  const alerts = useAlerts({ status: 'mo', page: 1, pageSize: 100 });
  const techs = useTechnicians();
  useEffect(() => { if (open) { setF({ ...EMPTY_FORM, alertId: initialAlertId ?? '' }); setSubmitted(false); setError(null); create.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof CreateForm>(k: K, v: CreateForm[K]) => setF((s) => ({ ...s, [k]: v }));
  const openAlerts = useMemo(() => (alerts.data?.items ?? []).filter((a) => !f.siteId || a.siteId === f.siteId), [alerts.data, f.siteId]);
  const errors = submitted ? validateCreate(f, today) : {};

  const pickAlert = (id: string) => {
    const a = alerts.data?.items.find((x) => x.id === id);
    setF((s) => ({ ...s, alertId: id, ...(a ? { siteId: a.siteId, priority: a.severity } : {}) }));
  };
  const submit = () => {
    setSubmitted(true);
    if (Object.keys(validateCreate(f, today)).length) return;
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
          <Select id="tk-site" label="Công trình" required value={f.siteId} error={errors.siteId} disabled={alertSelected}
            options={(sites.data?.items ?? []).map((s) => ({ value: s.id, label: s.name }))} onChange={(e) => setF((s) => ({ ...s, siteId: e.target.value, alertId: '' }))} />
          <Select id="tk-alert" label="Cảnh báo liên quan" hint="Nếu đã có phiếu đang mở cho cảnh báo này, phiếu đó sẽ được mở lại." placeholder="Không liên kết cảnh báo" value={f.alertId}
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
