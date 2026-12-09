'use client';
import { useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { SEARCH_MIN_LENGTH, type SearchHit } from '@dt/shared';
import { useShellSearch } from '@/core';
import { useDebouncedValue, useSearch } from '@/lib/api/hooks';
import { SEARCH_SECTIONS, searchHitHref, type SearchSection } from './searchHref';

export const SEARCH_DEBOUNCE_MS = 250;
type Row = { section: SearchSection; hit: SearchHit };

/** Renders nothing itself except the results dropdown; it drives the core top-bar search field via `useShellSearch`. Mount inside AppShell. */
export function GlobalSearch() {
  const router = useRouter();
  const pathname = usePathname();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [rect, setRect] = useState<{ left: number; top: number; width: number } | null>(null);
  const debounced = useDebouncedValue(q.trim(), SEARCH_DEBOUNCE_MS);
  const long = debounced.length >= SEARCH_MIN_LENGTH;
  const query = useSearch(debounced);
  useShellSearch({ value: q, onChange: (v) => { setQ(v); setOpen(true); setActive(0); } });

  const rows = useMemo<Row[]>(() => (long && query.data ? SEARCH_SECTIONS.flatMap(({ key }) => query.data![key].map((hit) => ({ section: key, hit }))) : []), [long, query.data]);
  useEffect(() => { setOpen(false); setActive(0); }, [pathname]);
  const ready = long && q.trim() === debounced && !query.isFetching && !query.isError && !!query.data;
  const go = (r: Row) => {
    const href = searchHitHref(r.section, r.hit);
    if (!href) return;
    setOpen(false); setQ(''); router.push(href);
  };
  useEffect(() => { document.querySelector('[data-global-search-panel] [aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' }); }, [active, ready, open]);

  // The input belongs to core TopBar (and is re-created when the field becomes controlled): delegate on document.
  useEffect(() => {
    const field = () => document.querySelector<HTMLInputElement>('header input[type="search"]');
    const isField = (t: EventTarget | null) => !!t && t === field();
    const place = () => {
      const el = field(); if (!el) return;
      const r = el.getBoundingClientRect();
      setRect((o) => (o && o.left === r.left && o.top === r.bottom + 6 && o.width === r.width ? o : { left: r.left, top: r.bottom + 6, width: r.width }));
    };
    const onKey = (e: KeyboardEvent) => {
      if (!isField(e.target)) return;
      if (e.key === 'Escape') { setOpen(false); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!ready || !rows.length) return;
        e.preventDefault(); setOpen(true);
        setActive((a) => (e.key === 'ArrowDown' ? (a + 1) % rows.length : (a - 1 + rows.length) % rows.length));
      } else if (e.key === 'Enter' && open && ready && rows[active]) { e.preventDefault(); go(rows[active]); }
    };
    const onFocus = (e: FocusEvent) => { if (isField(e.target)) { place(); setOpen(true); } };
    const onDown = (e: MouseEvent) => { if (!isField(e.target) && !(e.target as Element).closest?.('[data-global-search-panel]')) setOpen(false); };
    place();
    window.addEventListener('resize', place);
    document.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('mousedown', onDown);
    return () => { window.removeEventListener('resize', place); document.removeEventListener('keydown', onKey); document.removeEventListener('focusin', onFocus); document.removeEventListener('mousedown', onDown); };
  });

  if (!open || !rect || q.trim().length === 0) return null;
  const typing = q.trim().length < SEARCH_MIN_LENGTH;
  let body;
  if (typing) body = <p className="px-4 py-3 text-sm text-muted">Nhập ít nhất {SEARCH_MIN_LENGTH} ký tự để tìm kiếm</p>;
  else if (q.trim() !== debounced || query.isFetching) body = <p role="status" className="px-4 py-3 text-sm text-muted">Đang tìm kiếm…</p>;
  else if (query.isError) body = <p role="alert" className="px-4 py-3 text-sm text-red-600">Không thể tìm kiếm lúc này. Vui lòng thử lại.</p>;
  else if (!rows.length) body = <p className="px-4 py-3 text-sm text-muted">Không tìm thấy kết quả phù hợp</p>;
  else {
    body = (
      <>
        {SEARCH_SECTIONS.map(({ key, title }) => {
          const items = rows.filter((r) => r.section === key);
          if (!items.length) return null;
          return (
            <li key={key} role="presentation">
              <p className="px-4 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-muted">{title}</p>
              <ul role="group" aria-label={title}>
                {items.map((r) => {
                  const idx = rows.indexOf(r);
                  return (
                    <li key={`${key}-${r.hit.id}`} role="option" aria-selected={idx === active} data-testid="search-hit"
                      onMouseEnter={() => setActive(idx)} onClick={() => go(r)}
                      className={`flex cursor-pointer items-center justify-between gap-3 px-4 py-2 text-sm ${idx === active ? 'bg-slate-100' : ''}`}>
                      <span className="min-w-0"><span className="block truncate font-medium text-ink">{r.hit.label}</span>{r.hit.sublabel && <span className="block truncate text-xs text-muted">{r.hit.sublabel}</span>}</span>
                      {r.hit.draft && <span className="shrink-0 rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-700">Bản nháp</span>}
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </>
    );
  }
  const list = !typing && rows.length && q.trim() === debounced && !query.isFetching && !query.isError;
  return (
    <div data-global-search-panel style={{ position: 'fixed', left: rect.left, top: rect.top, width: rect.width }}
      className="z-50 max-h-[26rem] overflow-y-auto rounded-xl border border-line bg-surface py-1 shadow-xl">
      {list ? <ul role="listbox" aria-label="Kết quả tìm kiếm">{body}</ul> : body}
    </div>
  );
}
