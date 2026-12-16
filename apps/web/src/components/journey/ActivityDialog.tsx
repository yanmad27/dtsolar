'use client';
import { useRef, useState, type FormEvent } from 'react';
import { Paperclip, X } from 'lucide-react';
import {
  CUSTOMER_ACTIVITY_FILE_ENTITY, CUSTOMER_ACTIVITY_LABELS, CUSTOMER_ACTIVITY_NOTE_MAX, CUSTOMER_ACTIVITY_TYPES,
  type CustomerActivityDto, type CustomerActivityType, type JourneySiteDto,
} from '@dt/shared';
import { AttachmentList, Button, DatePicker, Modal, Select, Textarea, formatBytes, uploadFile, validateFile, useToast, vnDateOf } from '@/core';
import { HttpError } from '@/lib/api/client';
import { useCreateActivity, useUpdateActivity } from '@/lib/api/hooks';
import { dayToIso, realToday } from './journeyLogic';

const FORM_ID = 'activity-form';

export interface ActivityDialogProps {
  customerId: string;
  sites: Pick<JourneySiteDto, 'id' | 'name' | 'code'>[];
  /** Edit mode when set. */
  activity?: CustomerActivityDto;
  /** Create mode prefill (suggestions). */
  defaultType?: CustomerActivityType;
  defaultSiteId?: string;
  onClose: () => void;
}

export function ActivityDialog({ customerId, sites, activity, defaultType, defaultSiteId, onClose }: ActivityDialogProps) {
  const create = useCreateActivity(customerId);
  const update = useUpdateActivity(customerId);
  const { toast } = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [saved, setSaved] = useState<CustomerActivityDto | undefined>(activity); // set after create when an upload failed → attachments retry
  const [type, setType] = useState<string>(activity?.type ?? defaultType ?? 'goi_dien');
  const [date, setDate] = useState<string | null>(activity ? vnDateOf(new Date(activity.occurredAt)) : null);
  const [siteId, setSiteId] = useState(activity?.siteId ?? defaultSiteId ?? '');
  const [note, setNote] = useState(activity?.note ?? '');
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const day = date ?? realToday();
  const editing = !!saved;
  const original = saved;

  function pick(list: FileList | null) {
    const picked = Array.from(list ?? []);
    if (fileInput.current) fileInput.current.value = '';
    for (const f of picked) {
      const bad = validateFile(f);
      if (bad) { setError(`${f.name}: ${bad}`); return; }
    }
    setError(null);
    setFiles((p) => [...p, ...picked]);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!day) { setError('Vui lòng nhập ngày hợp lệ (dd/MM/yyyy).'); return; }
    // Unchanged date on edit keeps the original time-of-day.
    const occurredAt = original && day === vnDateOf(new Date(original.occurredAt)) ? original.occurredAt : dayToIso(day);
    const body = { type: type as CustomerActivityType, occurredAt, siteId: siteId || null, note: note.trim() || null };
    setBusy(true);
    let row: CustomerActivityDto;
    try {
      row = saved ? await update.mutateAsync({ id: saved.id, ...body }) : await create.mutateAsync(body);
    } catch (err) {
      setBusy(false);
      setError(err instanceof HttpError ? err.details?.join('; ') ?? err.message : 'Không lưu được hoạt động. Vui lòng thử lại.');
      return;
    }
    const failed: string[] = [];
    for (const f of files) {
      try { await uploadFile(f, { entityType: CUSTOMER_ACTIVITY_FILE_ENTITY, entityId: row.id, module: 'customers' }); } catch { failed.push(f.name); }
    }
    setBusy(false);
    if (failed.length) {
      setSaved(row); setFiles([]);
      setError(`Đã lưu hoạt động nhưng không tải lên được: ${failed.join(', ')}. Thử lại bằng phần "Tệp đính kèm" bên dưới.`);
      return;
    }
    toast({ title: saved ? 'Đã cập nhật hoạt động' : 'Đã thêm hoạt động', tone: 'success' });
    onClose();
  }

  return (
    <Modal open onClose={onClose} title={editing ? 'Sửa hoạt động' : 'Thêm hoạt động'}
      footer={<><Button variant="secondary" onClick={onClose}>{saved && !activity ? 'Đóng' : 'Hủy'}</Button><Button type="submit" form={FORM_ID} loading={busy}>{busy ? 'Đang lưu...' : 'Lưu hoạt động'}</Button></>}>
      <form id={FORM_ID} onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
        <Select id="act-type" label="Loại hoạt động" required placeholder={false} options={CUSTOMER_ACTIVITY_TYPES.map((t) => ({ value: t, label: CUSTOMER_ACTIVITY_LABELS[t] }))} value={type} onChange={(e) => setType(e.target.value)} />
        <DatePicker id="act-date" label="Ngày" required value={day} onChange={setDate} />
        <Select id="act-site" label="Công trình (tùy chọn)" placeholder="Không gắn công trình" options={sites.map((s) => ({ value: s.id, label: s.code ? `${s.name} (${s.code})` : s.name }))} value={siteId} onChange={(e) => setSiteId(e.target.value)} />
        <Textarea id="act-note" label="Ghi chú" rows={4} value={note} onChange={(e) => setNote(e.target.value)} maxLength={CUSTOMER_ACTIVITY_NOTE_MAX} />
        {editing ? (
          <AttachmentList entityType={CUSTOMER_ACTIVITY_FILE_ENTITY} entityId={saved!.id} upload={{ module: 'customers' }} canDelete defaultOpen />
        ) : (
          <div className="space-y-2">
            <input ref={fileInput} type="file" multiple hidden data-testid="activity-file-input" onChange={(e) => pick(e.target.files)} />
            <Button variant="secondary" size="sm" onClick={() => fileInput.current?.click()}><Paperclip className="h-4 w-4" aria-hidden="true" />Đính kèm tệp</Button>
            {files.length > 0 && (
              <ul className="space-y-1 text-sm">
                {files.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{f.name} <span className="text-xs text-muted">({formatBytes(f.size)})</span></span>
                    <button type="button" aria-label={`Bỏ ${f.name}`} onClick={() => setFiles((p) => p.filter((_, j) => j !== i))} className="rounded p-1 text-muted hover:text-ink"><X className="h-4 w-4" aria-hidden="true" /></button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {error && <p role="alert" className="text-sm text-sev-high">{error}</p>}
      </form>
    </Modal>
  );
}
