'use client';
import { useState, type ReactNode } from 'react';
import { CUSTOMER_ACTIVITY_LABELS, CUSTOMER_ACTIVITY_NOTE_MAX, CUSTOMER_ACTIVITY_TYPES, CustomerActivityPermission, type CustomerActivityInput, type CustomerActivityType, type SiteLifecycleStage } from '@dt/shared';
import { Button, Can, useToast } from '@/core';
import { HttpError } from '@/lib/api/client';
import { useCreateActivity } from '@/lib/api/hooks';
import { dayToIso, realToday } from './journeyLogic';

/** Most likely activity for a site in its current stage. */
const DEFAULT_TYPE_BY_STAGE: Record<SiteLifecycleStage, CustomerActivityType> = {
  tu_van: 'goi_dien', khao_sat: 'khao_sat', bao_gia: 'gui_bao_gia', lap_dat: 'ghi_chu', van_hanh: 'ghi_chu', bao_tri: 'ghi_chu',
};
export const defaultActivityType = (stage?: SiteLifecycleStage | null): CustomerActivityType => (stage ? DEFAULT_TYPE_BY_STAGE[stage] : undefined) ?? 'goi_dien';

export interface QuickActivityProps {
  customerId: string;
  /** Prefilled site (hub). */
  siteId?: string | null;
  /** Current stage of that site → default type. */
  stage?: SiteLifecycleStage | null;
  /** Final say on the request body (extend later without touching the form). */
  buildPayload?: (base: CustomerActivityInput) => CustomerActivityInput;
  /** Extra controls rendered before "Lưu". */
  extra?: ReactNode;
  onDone?: () => void;
}

/** Inline activity row: type chips (default by stage), optional note, "Lưu". Gated by `customers:activity_write`. */
export function QuickActivity({ customerId, siteId, stage, buildPayload, extra, onDone }: QuickActivityProps) {
  const create = useCreateActivity(customerId);
  const { toast } = useToast();
  const [picked, setPicked] = useState<CustomerActivityType | null>(null); // null = follow the default
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const type = picked ?? defaultActivityType(stage);

  async function save() {
    setError(null);
    const base: CustomerActivityInput = { type, occurredAt: dayToIso(realToday()), siteId: siteId || null, note: note.trim() || null };
    try {
      await create.mutateAsync(buildPayload ? buildPayload(base) : base);
      toast({ title: `Đã ghi hoạt động: ${CUSTOMER_ACTIVITY_LABELS[type]}`, tone: 'success' });
      setPicked(null); setNote('');
      onDone?.();
    } catch (err) {
      setError(err instanceof HttpError ? err.details?.join('; ') ?? err.message : 'Không lưu được hoạt động. Vui lòng thử lại.');
    }
  }

  return (
    <Can permission={CustomerActivityPermission.WRITE}>
      <div className="space-y-2" data-testid="quick-activity">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Chọn loại hoạt động nhanh">
          {CUSTOMER_ACTIVITY_TYPES.map((t) => (
            <button key={t} type="button" aria-pressed={t === type} onClick={() => setPicked(t)}
              className={`rounded-full border px-3 py-1 text-sm ${t === type ? 'border-brand-600 bg-brand-50 font-semibold text-brand-700' : 'border-line text-ink hover:border-brand-600'}`}>{CUSTOMER_ACTIVITY_LABELS[t]}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="text" aria-label="Ghi chú hoạt động" placeholder="Ghi chú (tùy chọn)" value={note} maxLength={CUSTOMER_ACTIVITY_NOTE_MAX} onChange={(e) => setNote(e.target.value)}
            className="h-9 min-w-[220px] flex-1 rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-brand-600 focus:outline-none" />
          {extra}
          <Button size="sm" loading={create.isPending} disabled={create.isPending} onClick={() => void save()}>Lưu</Button>
        </div>
        {error && <p role="alert" className="text-sm text-sev-high">{error}</p>}
      </div>
    </Can>
  );
}
