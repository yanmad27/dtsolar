'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, Calendar, ChevronDown, CircleAlert, FileText, Mail, Phone, RefreshCw, SquarePen, User } from 'lucide-react';
import { TICKET_NOTES_MAX, TICKET_STATUS_LABELS, type ChecklistItem as TicketChecklistItem, type TicketStatus } from '@dt/shared';
import { AttachmentList, Button, Checklist, ErrorState, LoadingSkeleton, Menu, Modal, SidePanel, Stepper, StatusBadge, Textarea, type ChecklistItem } from '@/core';
import { useAuth } from '@/lib/api/auth';
import { SiteNameLink, siteMonitoringHref } from '@/components/siteLinks';
import { canWorkOnTicket } from '@/components/maintenance/ticketPermissions';
import { cardDate } from '@/components/maintenance/ticketLogic';
import { useChangeTicketStatus, useTicket, useUpdateTicket } from '@/lib/api/hooks';
import { HttpError } from '@/lib/api/client';
import { allowedTransitions, stepperSteps, transitionGuard, transitionLabel, contactLine, NOTE_REQUIRED, TICKET_LOCKED_REASON, type TransitionGuard } from './ticketDrawerLogic';
import { errorStateProps, withTraceId } from '@/lib/api/errors';

const msg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

function Section({ title, icon, children }: { title?: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="my-1 rounded-card border border-line bg-white px-2.5 py-1.5">
      {title && <h3 className="mb-1.5 flex items-center gap-1.5 text-[15px] font-bold text-ink">{icon}{title}</h3>}
      {children}
    </section>
  );
}
function Row({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 py-[2px] text-xs">
      <span className="mt-0.5 shrink-0 text-muted [&>svg]:h-3.5 [&>svg]:w-3.5" aria-hidden="true">{icon}</span>
      <dt className="w-[88px] shrink-0 whitespace-nowrap text-ink">{label}</dt>
      <dd className="min-w-0 flex-1 text-[11px] font-medium text-ink">{children}</dd>
    </div>
  );
}

export function TicketDrawer({ ticketId, today, onClose }: { ticketId: string; today: string | null; onClose: () => void }) {
  const q = useTicket(ticketId);
  const { user } = useAuth();
  const update = useUpdateTicket(ticketId);
  const change = useChangeTicketStatus(ticketId);
  const [error, setError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<{ to: TicketStatus; guard: TransitionGuard } | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const [optimistic, setOptimistic] = useState<TicketChecklistItem[] | null>(null);
  const [notes, setNotes] = useState<string | null>(null);
  useEffect(() => { setError(null); setPrompt(null); setNotes(null); setNoteDraft(''); setNoteError(null); setOptimistic(null); }, [ticketId]);

  const t = q.data;
  if (q.isPending || q.isError || !t) {
    const notFound = q.error instanceof HttpError && q.error.status === 404;
    return (
      <SidePanel className="h-full" title={q.isPending ? 'Đang tải…' : 'Phiếu bảo trì'} onClose={onClose}>
        {q.isPending ? <LoadingSkeleton lines={8} />
          : notFound ? <ErrorState title="Không tìm thấy phiếu bảo trì" />
          : <ErrorState title="Không thể tải phiếu bảo trì" message={msg(q.error, '')} {...errorStateProps(q.error)} onRetry={() => void q.refetch()} />}
      </SidePanel>
    );
  }

  const due = cardDate(t, today);
  const items: ChecklistItem[] = (optimistic ?? t.checklist).map((c, i) => ({ id: String(i), label: c.text, checked: c.done }));
  const noteValue = notes ?? t.notes ?? '';

  const toggle = (_id: string, _c: boolean, next: ChecklistItem[]) => {
    setError(null);
    const checklist: TicketChecklistItem[] = next.map((n) => ({ text: n.label, done: n.checked }));
    setOptimistic(checklist);
    update.mutate({ checklist }, { onError: (e) => setError(withTraceId(msg(e, 'Không thể lưu checklist'), e)), onSettled: () => setOptimistic(null) });
  };
  const saveNotes = () => {
    if (notes === null || notes === (t.notes ?? '') || notes.length > TICKET_NOTES_MAX) return;
    setError(null);
    const sent = notes;
    // Keep newer typing: only drop the draft when it is still the value that was saved.
    update.mutate({ notes: sent.trim() === '' ? null : sent }, { onError: (e) => setError(withTraceId(msg(e, 'Không thể lưu ghi chú'), e)), onSuccess: () => setNotes((cur) => (cur === sent ? null : cur)) });
  };
  const run = (to: TicketStatus, note?: string) => {
    setError(null);
    change.mutate({ status: to, ...(note ? { note } : {}) }, { onError: (e) => setError(withTraceId(msg(e, 'Không thể cập nhật trạng thái'), e)), onSuccess: () => { setPrompt(null); setNoteDraft(''); } });
  };
  const request = (to: TicketStatus) => {
    const guard = transitionGuard(t, to);
    if (guard?.kind === 'assignee') { setError(guard.message); return; }
    if (guard?.kind === 'note') { setPrompt({ to, guard }); return; }
    run(to);
  };

  const locked = t.status === 'hoan_thanh';
  const mayWork = canWorkOnTicket(user, t);
  const mayEdit = mayWork && !locked;
  const next = mayWork ? allowedTransitions(t.status) : [];
  const menu = next.map((to) => ({ key: to, label: transitionLabel(to), onSelect: () => request(to) }));
  const customer = t.customer;

  return (
    <>
      <SidePanel className="h-full" title={<span className="flex items-center gap-2">{t.code}<StatusBadge kind="severity" value={t.priority} size="sm" /></span>} onClose={onClose}
        footer={next.length > 0 ? (
          <Menu label="Cập nhật trạng thái" items={menu} className="w-full"
            trigger={(p) => (
              <button type="button" {...p} disabled={change.isPending} className="flex h-12 w-full items-center justify-center gap-2 rounded-md bg-brand-600 px-4 text-[15px] font-bold text-white hover:bg-brand-700 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-1">
                <RefreshCw className="h-4 w-4" aria-hidden="true" /><span className="flex-1 text-center">Cập nhật trạng thái</span><span className="h-6 w-px bg-white/50" aria-hidden="true" /><ChevronDown className="h-4 w-4" aria-hidden="true" />
              </button>
            )} />
        ) : <p className="w-full text-center text-xs text-muted">{t.status === 'hoan_thanh' ? 'Phiếu đã hoàn thành, không thể đổi trạng thái' : 'Bạn không có quyền đổi trạng thái phiếu này'}</p>}>
        <div className="space-y-0.5 [&_li]:gap-1">
          <Stepper steps={stepperSteps(t)} density="compact" className="pb-1" />
          {locked && <p role="note" className="flex items-start gap-1.5 rounded-md bg-slate-100 px-2.5 py-2 text-xs text-muted"><CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />{TICKET_LOCKED_REASON}</p>}
          {error && <p role="alert" className="flex items-start gap-1.5 rounded-md bg-red-50 px-2.5 py-2 text-xs text-sev-high"><CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />{error}</p>}
          <Section title="Thông tin chung">
            <dl>
              <Row icon={<Building2 />} label="Công trình"><SiteNameLink siteId={t.siteId} name={t.siteName} fallback="—" className="text-brand-700 hover:underline" />{t.siteId && <Link href={siteMonitoringHref(t.siteId)} className="ml-3 text-brand-700 hover:underline">Xem giám sát</Link>}</Row>
              <Row icon={<CircleAlert />} label="Vấn đề">{t.issue ?? t.title}</Row>
              <Row icon={<User />} label="Người phụ trách">{t.assignee?.fullName ?? 'Chưa phân công'}</Row>
              <Row icon={<Calendar />} label="Hạn xử lý"><span className={due.tone === 'overdue' || due.tone === 'today' ? 'text-sev-high' : undefined}>{t.dueDate ? due.text : '—'}</span></Row>
              <Row icon={<FileText />} label="Trạng thái"><StatusBadge kind="ticket" value={t.status} icon={false} className={t.status === 'dang_xu_ly' ? '!bg-blue-100 !text-blue-700' : undefined} /></Row>
            </dl>
          </Section>
          <Section title="Thông tin khách hàng">
            <dl>
              <Row icon={<Building2 />} label="Khách hàng">{customer?.name ?? '—'}</Row>
              <Row icon={<Phone />} label="Liên hệ">{customer ? contactLine(customer) : '—'}</Row>
              <Row icon={<Mail />} label="Email">{customer?.email ?? '—'}</Row>
            </dl>
          </Section>
          <Section>
            <div className="[&_li]:py-0 [&_label]:text-xs [&_ul]:space-y-0.5"><Checklist title="Checklist công việc" items={items} onChange={toggle} strikeDone={false} muteDone={false} boxSize={18} titleStyle="strong" readOnly={!mayEdit || items.length === 0 || update.isPending} /></div>
          </Section>
          <Section title="Ghi chú" icon={<SquarePen className="h-4 w-4 text-brand-600" aria-hidden="true" />}>
            <div className="[&_label[for=ticket-notes]]:sr-only"><Textarea id="ticket-notes" label="Ghi chú" className="text-[11px]! leading-[18px] py-1" rows={2} limit={TICKET_NOTES_MAX} readOnly={!mayEdit} value={noteValue} onChange={(e) => setNotes(e.target.value)} onBlur={saveNotes} /></div>
          </Section>
          <AttachmentList entityType="ticket" entityId={t.id} upload={{ module: 'tickets' }} />
        </div>
      </SidePanel>
      <Modal open={!!prompt} onClose={() => { setPrompt(null); setNoteError(null); }} title="Khách hàng chưa xác nhận"
        footer={<><Button variant="secondary" onClick={() => setPrompt(null)}>Hủy</Button><Button disabled={change.isPending} onClick={() => { if (!noteDraft.trim()) { setNoteError(NOTE_REQUIRED); return; } setNoteError(null); run('dang_xu_ly', noteDraft.trim()); }}><RefreshCw size={16} aria-hidden /> Xác nhận</Button></>}>
        <Textarea id="ticket-status-note" label={prompt?.guard?.message ?? 'Ghi chú'} required limit={TICKET_NOTES_MAX} maxLength={TICKET_NOTES_MAX} value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)}
          error={noteError ?? undefined} hint={`Chuyển từ "${TICKET_STATUS_LABELS.cho_khach_xac_nhan}" về "${TICKET_STATUS_LABELS.dang_xu_ly}"`} />
        {error && prompt && <p role="alert" className="mt-2 text-xs text-sev-high">{error}</p>}
      </Modal>
    </>
  );
}
