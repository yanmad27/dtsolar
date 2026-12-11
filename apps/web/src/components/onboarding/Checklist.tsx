'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Check, ChevronDown, Rocket } from 'lucide-react';
import { ONBOARDING_ITEMS, type OnboardingDto } from '@dt/shared';
import { Button } from '@/core';

export interface ChecklistProps {
  data: OnboardingDto['checklist'];
  /** Open state is owned by the host so the "dt:onboarding:open" event can expand it. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDismiss: () => void;
  onReplayTour: () => void;
}

export function Checklist({ data, open, onOpenChange, onDismiss, onReplayTour }: ChecklistProps) {
  const [busy, setBusy] = useState(false);
  const done = data.items.filter((i) => i.done).length;
  const total = data.items.length;
  const wrap = async (fn: () => void) => { setBusy(true); try { fn(); } finally { setBusy(false); } };
  return (
    <div className="fixed bottom-4 left-4 z-40 lg:left-[274px]" data-testid="onboarding-checklist">
      {open && (
        <section aria-label="Bắt đầu nhanh" className="mb-2 w-[min(20rem,calc(100vw-2rem))] rounded-card border border-line bg-surface p-4 shadow-pop">
          <h2 className="text-sm font-semibold text-ink">Bắt đầu nhanh</h2>
          <ul className="mt-3 space-y-3">
            {data.items.map((it) => {
              const def = ONBOARDING_ITEMS[it.key];
              if (!def) return null;
              return (
                <li key={it.key} className="flex gap-2.5" data-done={it.done}>
                  <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${it.done ? 'border-brand-600 bg-brand-600 text-white' : 'border-line text-transparent'}`}><Check size={12} /></span>
                  <div className="min-w-0 text-sm">
                    <Link href={def.href} className={`font-medium hover:underline ${it.done ? 'text-muted line-through' : 'text-ink'}`}>{def.label}</Link>
                    {def.optional && <span className="ml-1 text-xs text-muted">(tuỳ chọn)</span>}
                    {!it.done && <p className="text-xs text-muted">{def.hint}</p>}
                    <span className="sr-only">{it.done ? 'Đã hoàn thành' : 'Chưa hoàn thành'}</span>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="mt-4 flex items-center justify-between gap-2">
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => wrap(onReplayTour)}>Xem lại hướng dẫn</Button>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => wrap(onDismiss)}>Ẩn</Button>
          </div>
        </section>
      )}
      <button
        type="button" aria-expanded={open} onClick={() => onOpenChange(!open)}
        className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-2 text-sm font-medium text-ink shadow-pop hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
      >
        <Rocket size={16} aria-hidden="true" className="text-brand-600" />
        Bắt đầu nhanh · {done}/{total}
        <ChevronDown size={14} aria-hidden="true" className={open ? '' : 'rotate-180'} />
      </button>
    </div>
  );
}
