'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, Users } from 'lucide-react';
import { cn } from '@/core';
import { useCustomers } from '@/lib/api/hooks';

export interface PickedCustomer { id: string; name: string }

/** Searchable customer select: server-side search (`q`, debounced), top results plus the selected customer always listed. Same look as the core Select with icon. */
export function CustomerCombobox({ id, label, required, error, value, onPick, placeholder = 'Chọn khách hàng' }: {
  id: string; label: string; required?: boolean; error?: string; value: PickedCustomer | null; onPick: (c: PickedCustomer) => void; placeholder?: string;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 250); return () => clearTimeout(t); }, [text]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) { setOpen(false); setText(''); } };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);
  const list = useCustomers({ q, page: 1, pageSize: 20 });
  const items = (list.data?.items ?? []).map((c) => ({ id: c.id, name: c.name }));
  if (value && !q && !items.some((c) => c.id === value.id)) items.unshift(value);
  const pick = (c: PickedCustomer) => { onPick(c); setOpen(false); setText(''); };
  return (
    <div className="flex flex-col gap-1" ref={box}>
      <label htmlFor={id} className="text-sm font-medium text-ink">{label}{required && <span className="text-sev-high" aria-hidden="true"> *</span>}</label>
      <div className={cn('relative flex h-10 items-center gap-2 rounded-control border bg-surface px-3 focus-within:ring-2 focus-within:ring-brand-600', error ? 'border-sev-high' : 'border-line')}>
        <Users className="pointer-events-none size-4 shrink-0 text-muted" aria-hidden />
        <input id={id} role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list" aria-invalid={error ? true : undefined} autoComplete="off"
          className="min-w-0 flex-1 bg-transparent py-2 text-sm text-ink placeholder:text-ink focus-visible:outline-none"
          placeholder={value?.name ?? placeholder} value={open ? text : value?.name ?? ''}
          onFocus={() => setOpen(true)} onChange={(e) => { setOpen(true); setText(e.target.value); }}
          onKeyDown={(e) => { if (e.key === 'Escape') { setOpen(false); setText(''); } if (e.key === 'Enter' && open) { e.preventDefault(); if (items[0]) pick(items[0]); } }} />
        <ChevronDown className="pointer-events-none size-4 shrink-0 text-muted" aria-hidden />
        {open && (
          <ul id={listId} role="listbox" aria-label="Khách hàng" className="absolute left-0 right-0 top-full z-20 mt-1 max-h-60 overflow-auto rounded-control border border-line bg-surface py-1 shadow-card">
            {items.map((c) => (
              <li key={c.id} role="option" aria-selected={c.id === value?.id} onMouseDown={(e) => { e.preventDefault(); pick(c); }}
                className={cn('cursor-pointer px-3 py-2 text-sm text-ink hover:bg-brand-50', c.id === value?.id && 'font-semibold')}>{c.name}</li>
            ))}
            {!items.length && <li className="px-3 py-2 text-sm text-muted">{list.isPending ? 'Đang tải...' : 'Không tìm thấy khách hàng'}</li>}
          </ul>
        )}
      </div>
      {error && <p id={`${id}-msg`} role="alert" className="text-xs text-sev-high">{error}</p>}
    </div>
  );
}
