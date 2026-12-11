'use client';
import { useState } from 'react';
import { Eye, RefreshCw, UserCog } from 'lucide-react';
import { TICKET_STATUS_LABELS, type TicketDto, type TicketStatus } from '@dt/shared';
import { Button, Menu, Modal, Select, Textarea } from '@/core';
import { useAuth } from '@/lib/api/auth';
import { useChangeTicketStatusById, useTechnicians, useUpdateTicketById } from '@/lib/api/hooks';
import { allowedTransitions, transitionGuard } from '@/app/(app)/maintenance/ticketDrawerLogic';
import { canManageTickets, canWorkOnTicket } from './ticketPermissions';
import { withTraceId } from '@/lib/api/errors';

const msg = (e: unknown, fb: string) => (e instanceof Error && e.message ? e.message : fb);

/** Card kebab ⋮: Xem chi tiết, Đổi người phụ trách, Cập nhật trạng thái (write actions are hidden by role). */
export function TicketActions({ ticket: t, onOpen }: { ticket: TicketDto; onOpen: (id: string) => void }) {
  const { user } = useAuth();
  const [dlg, setDlg] = useState<'assign' | 'status' | null>(null);
  const items = [{ label: 'Xem chi tiết', icon: <Eye size={16} />, onSelect: () => onOpen(t.id) }];
  if (canManageTickets(user) && t.status !== 'hoan_thanh') items.push({ label: 'Đổi người phụ trách', icon: <UserCog size={16} />, onSelect: () => setDlg('assign') });
  if (canWorkOnTicket(user, t) && allowedTransitions(t.status).length > 0) items.push({ label: 'Cập nhật trạng thái', icon: <RefreshCw size={16} />, onSelect: () => setDlg('status') });
  return (
    <>
      <Menu label={`Thao tác phiếu ${t.code}`} items={items} align="end" />
      {dlg === 'assign' && <AssignModal ticket={t} onClose={() => setDlg(null)} />}
      {dlg === 'status' && <StatusModal ticket={t} onClose={() => setDlg(null)} />}
    </>
  );
}

function AssignModal({ ticket: t, onClose }: { ticket: TicketDto; onClose: () => void }) {
  const techs = useTechnicians();
  const update = useUpdateTicketById();
  const [id, setId] = useState(t.assignee?.id ?? '');
  const [error, setError] = useState<string | null>(null);
  const save = () => update.mutate({ id: t.id, assigneeId: id || null }, { onSuccess: onClose, onError: (e) => setError(withTraceId(msg(e, 'Không thể đổi người phụ trách'), e)) });
  return (
    <Modal open onClose={onClose} title={`Đổi người phụ trách – ${t.code}`}
      footer={<><Button variant="secondary" onClick={onClose}>Hủy</Button><Button disabled={update.isPending} onClick={save}>Lưu</Button></>}>
      <Select id="assign-tech" label="Người phụ trách" placeholder="Chưa phân công" value={id} onChange={(e) => setId(e.target.value)}
        options={(techs.data ?? []).filter((x) => x.isActive || x.id === t.assignee?.id).map((x) => ({ value: x.id, label: x.fullName }))} />
      {error && <p role="alert" className="mt-2 text-xs text-sev-high">{error}</p>}
    </Modal>
  );
}

function StatusModal({ ticket: t, onClose }: { ticket: TicketDto; onClose: () => void }) {
  const change = useChangeTicketStatusById();
  const next = allowedTransitions(t.status);
  const [to, setTo] = useState<TicketStatus>(next[0]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const guard = transitionGuard(t, to);
  const save = () => {
    if (guard?.kind === 'assignee') { setError(guard.message); return; }
    if (guard?.kind === 'note' && !note.trim()) { setError(guard.message); return; }
    setError(null);
    change.mutate({ id: t.id, status: to, ...(note.trim() ? { note: note.trim() } : {}) }, { onSuccess: onClose, onError: (e) => setError(withTraceId(msg(e, 'Không thể cập nhật trạng thái'), e)) });
  };
  return (
    <Modal open onClose={onClose} title={`Cập nhật trạng thái – ${t.code}`}
      footer={<><Button variant="secondary" onClick={onClose}>Hủy</Button><Button disabled={change.isPending} onClick={save}>Cập nhật</Button></>}>
      <div className="space-y-3">
        <Select id="status-to" label="Trạng thái mới" placeholder={false} value={to} onChange={(e) => { setTo(e.target.value as TicketStatus); setError(null); }}
          options={next.map((s) => ({ value: s, label: TICKET_STATUS_LABELS[s] }))} />
        <Textarea id="status-note" label="Ghi chú" rows={3} maxLength={500} required={guard?.kind === 'note'} value={note} onChange={(e) => setNote(e.target.value)} />
        {error && <p role="alert" className="text-xs text-sev-high">{error}</p>}
      </div>
    </Modal>
  );
}
