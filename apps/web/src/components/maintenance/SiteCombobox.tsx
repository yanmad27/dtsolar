'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, Building2 } from 'lucide-react';
import { cn } from '@/core';
import { useSites } from '@/lib/api/hooks';

export interface PickedSite { id: string; name: string }

/**
 * Searchable site select (server-side `q`, debounced). The trigger always shows the selected site; the popup has the
 * search box (combobox) and listbox. Enter only selects when the results belong to the current input text.
 */
export function SiteCombobox({ id, label, required, error, value, onPick, placeholder = 'Chọn công trình' }: {
  id: string; label: string; required?: boolean; error?: string; value: PickedSite | null; onPick: (c: PickedSite) => void; placeholder?: string;
}) {
  const uid = useId();
  const listId = `${uid}-list`;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 250); return () => clearTimeout(t); }, [text]);
  const close = (refocus = false) => { setOpen(false); setText(''); setQ(''); if (refocus) trigger.current?.focus(); };
  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) close(); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);
  const list = useSites({ q, page: 1, pageSize: 20 });
  const items = (list.data?.items ?? []).map((c) => ({ id: c.id, name: c.name }));
  if (value && !q && !items.some((c) => c.id === value.id)) items.unshift(value);
  const ready = q === text.trim() && list.isSuccess && !list.isPlaceholderData;
  useEffect(() => { setActive(0); }, [q, list.data]);
  const optId = (i: number) => `${uid}-opt-${i}`;
  useEffect(() => { if (open) document.getElementById(optId(active))?.scrollIntoView?.({ block: 'nearest' }); }, [active, open, items.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (c: PickedSite) => { onPick(c); close(true); };
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); if (items.length) setActive((a) => Math.min(a + 1, items.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (ready && items[active]) pick(items[active]); }
  };
  return (
    <div className="relative flex flex-col gap-1" ref={box}>
      <label id={`${id}-label`} htmlFor={id} className="text-sm font-medium text-ink">{label}{required && <span className="text-sev-high" aria-hidden="true"> *</span>}</label>
      <button id={id} type="button" aria-labelledby={`${id}-label ${id}-value`} aria-haspopup="listbox" aria-expanded={open} aria-invalid={error ? true : undefined} onClick={() => (open ? close() : setOpen(true))}
        className={cn('flex h-10 w-full items-center gap-2 rounded-control border bg-surface px-3 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600', error ? 'border-sev-high' : 'border-line')} ref={trigger}>
        <Building2 className="size-4 shrink-0 text-muted" aria-hidden />
        <span id={`${id}-value`} className={cn('min-w-0 flex-1 truncate', value ? 'text-ink' : 'text-muted')}>{value?.name ?? placeholder}</span>
        <ChevronDown className="size-4 shrink-0 text-muted" aria-hidden />
      </button>
      {open && (
        <div className="absolute left-0 right-0 top-full z-20 mt-1 rounded-control border border-line bg-surface shadow-card">
          <input ref={search} role="combobox" aria-label="Tìm công trình" aria-expanded aria-controls={listId} aria-autocomplete="list" autoComplete="off"
            aria-activedescendant={ready && items[active] ? optId(active) : undefined} placeholder="Tìm theo tên hoặc mã công trình"
            className="w-full border-b border-line bg-transparent px-3 py-2 text-sm text-ink focus-visible:outline-none" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} />
          <ul id={listId} role="listbox" aria-label="Công trình" className="max-h-60 overflow-auto py-1">
            {list.isError ? (
              <li className="flex items-center justify-between gap-2 px-3 py-2 text-sm text-sev-high" role="alert">
                Không tải được danh sách công trình
                <button type="button" className="font-medium text-brand-600 hover:underline" onClick={() => void list.refetch()}>Thử lại</button>
              </li>
            ) : (
              <>
                {(ready ? items : []).map((c, i) => (
                  <li key={c.id} id={optId(i)} role="option" aria-selected={c.id === value?.id} onMouseDown={(e) => { e.preventDefault(); if (ready) pick(c); }} onMouseEnter={() => setActive(i)}
                    className={cn('cursor-pointer px-3 py-2 text-sm text-ink', i === active && 'bg-brand-50', c.id === value?.id && 'font-semibold')}>{c.name}</li>
                ))}
                {(!ready || !items.length) && <li className="px-3 py-2 text-sm text-muted">{ready ? 'Không tìm thấy công trình' : 'Đang tải...'}</li>}
              </>
            )}
          </ul>
        </div>
      )}
      {error && <p id={`${id}-msg`} role="alert" className="text-xs text-sev-high">{error}</p>}
    </div>
  );
}
