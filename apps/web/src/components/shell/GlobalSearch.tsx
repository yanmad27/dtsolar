'use client';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { SEARCH_MIN_LENGTH, type SearchHit } from '@dt/shared';
import { useShellSearch, type ShellSearchOption } from '@/core';
import { useDebouncedValue, useSearch } from '@/lib/api/hooks';
import { SEARCH_SECTIONS, searchHitHref, type SearchSection } from './searchHref';

export const SEARCH_DEBOUNCE_MS = 250;
type Row = { section: SearchSection; hit: SearchHit };
const TITLES = Object.fromEntries(SEARCH_SECTIONS.map((s) => [s.key, s.title])) as Record<SearchSection, string>;

/** Renders nothing itself; it feeds the core top-bar search combobox through `useShellSearch({ results })`. Mount inside AppShell. */
export function GlobalSearch() {
  const router = useRouter();
  const [q, setQ] = useState('');
  const trimmed = q.trim();
  const debounced = useDebouncedValue(trimmed, SEARCH_DEBOUNCE_MS);
  const long = debounced.length >= SEARCH_MIN_LENGTH;
  const query = useSearch(debounced);
  const ready = long && trimmed === debounced && !query.isFetching && !query.isError && !!query.data;

  const rows = useMemo<Row[]>(() => (ready ? SEARCH_SECTIONS.flatMap(({ key }) => query.data![key].map((hit) => ({ section: key, hit }))) : []), [ready, query.data]);
  const byKey = useMemo(() => new Map(rows.map((r) => [`${r.section}-${r.hit.id}`, r])), [rows]);
  const options = useMemo<ShellSearchOption[]>(() => rows.map((r) => ({ key: `${r.section}-${r.hit.id}`, label: r.hit.label })), [rows]);

  let emptyText: string | undefined;
  if (trimmed.length === 0 || options.length) emptyText = undefined;
  else if (trimmed.length < SEARCH_MIN_LENGTH) emptyText = `Nhập ít nhất ${SEARCH_MIN_LENGTH} ký tự để tìm kiếm`;
  else if (trimmed !== debounced || query.isFetching) emptyText = 'Đang tìm kiếm…';
  else if (query.isError) emptyText = 'Không thể tìm kiếm lúc này. Vui lòng thử lại.';
  else emptyText = 'Không tìm thấy kết quả phù hợp';

  const results = useMemo(() => ({
    options,
    emptyText,
    autoHighlightFirst: true,
    onSelect: (o: ShellSearchOption) => {
      const r = byKey.get(o.key);
      const href = r && searchHitHref(r.section, r.hit);
      if (!href) return;
      setQ(''); router.push(href);
    },
    renderOption: (o: ShellSearchOption) => {
      const r = byKey.get(o.key);
      if (!r) return o.label;
      const first = rows.findIndex((x) => x.section === r.section) === rows.indexOf(r);
      return (
        <>
          {first && <span aria-hidden="true" className="-mx-4 -mt-2 mb-1 block px-4 pt-1 text-xs font-semibold uppercase tracking-wide text-muted">{TITLES[r.section]}</span>}
          <span data-testid="search-hit" className="flex items-center justify-between gap-3">
            <span className="min-w-0"><span className="block truncate font-medium text-ink">{r.hit.label}</span>{r.hit.sublabel && <span className="block truncate text-xs text-muted">{r.hit.sublabel}</span>}</span>
            {r.hit.draft && <span className="shrink-0 rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-700">Bản nháp</span>}
          </span>
        </>
      );
    },
  }), [options, emptyText, byKey, rows, router]);

  useShellSearch({ value: q, onChange: setQ, results });
  return null;
}
