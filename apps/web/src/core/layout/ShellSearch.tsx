'use client';
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '../cn';

export const DEFAULT_SEARCH_PLACEHOLDER = 'Tìm kiếm khách hàng, công trình, thiết bị…';

export interface ShellSearchOption {
  /** Stable key, unique within `options`; used to build the option's DOM id. */
  key: string;
  /** Plain-text label (default rendering, accessible name). */
  label: string;
  /** Optional group heading. Consecutive options with the same `group` form one `role="group"` named by that heading (not an option; arrow keys skip it). Options without `group` render ungrouped. */
  group?: string;
}

/** Results slot: the shell renders an anchored listbox under the input and wires the combobox ARIA. */
export interface ShellSearchResults {
  options: ShellSearchOption[];
  /** Called on Enter over the active option or a click. The popover closes afterwards. */
  onSelect: (option: ShellSearchOption) => void;
  /** Custom option content; default is the label. `active` is true for the keyboard/hover-highlighted option. */
  renderOption?: (option: ShellSearchOption, state: { active: boolean }) => ReactNode;
  /** Shown instead of the list when `options` is empty (e.g. "Không có kết quả"); nothing opens when omitted. */
  emptyText?: string;
  /** Shown instead of `emptyText` when `options` is empty and the search failed (e.g. "Không thể tìm kiếm lúc này"). Keeps the popover open like `emptyText`. */
  errorText?: string;
  /** Live-region role of `errorText`: `'alert'` (assertive) or `'status'` (polite). Default `'status'`. `emptyText` is always `status`. */
  errorRole?: 'alert' | 'status';
  /** Accessible name of the listbox; default "Kết quả tìm kiếm". */
  listLabel?: string;
  /** Opt-in: while the list is open the first option is active by default (Enter alone selects it). Resets to the first option after results change unless the user arrowed to a key that still exists. */
  autoHighlightFirst?: boolean;
}

export interface ShellSearchConfig {
  /** Optional results popover with WAI-ARIA combobox semantics (see docs/ui-core.md). Absent → the plain field renders. */
  results?: ShellSearchResults;
  placeholder?: string;
  /** Provide `value` + `onChange` to control the field; omit both to keep it uncontrolled. */
  value?: string;
  onChange?: (value: string) => void;
  /** Accessible label; default "Tìm kiếm". */
  label?: string;
}

const ConfigCtx = createContext<ShellSearchConfig | null>(null);
interface Registry { set: (owner: string, c: ShellSearchConfig) => void; remove: (owner: string) => void }
const RegistryCtx = createContext<Registry | null>(null);

/** Overrides are keyed by owner (one per `useShellSearch` call); the latest registration wins, and an unmount removes only its own entry. */
export function ShellSearchProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<[string, ShellSearchConfig][]>([]);
  const registry = useMemo<Registry>(() => ({
    // re-registering an owner moves it to the end: the latest registration is shown
    set: (owner, c) => setEntries((e) => [...e.filter(([o]) => o !== owner), [owner, c]]),
    remove: (owner) => setEntries((e) => (e.some(([o]) => o === owner) ? e.filter(([o]) => o !== owner) : e)),
  }), []);
  const config = entries.length ? entries[entries.length - 1][1] : null;
  return <RegistryCtx.Provider value={registry}><ConfigCtx.Provider value={config}>{children}</ConfigCtx.Provider></RegistryCtx.Provider>;
}

/**
 * Per-page override of the top-bar search. Call inside a page rendered in AppShell; the override is removed on unmount.
 * Several mounted callers are allowed: the latest registration is shown and unmounting one never clears another's.
 * `onChange` may be an inline function: the latest one is always called.
 */
export function useShellSearch(config: ShellSearchConfig): void {
  const registry = useContext(RegistryCtx);
  const owner = useId();
  const latest = useRef(config.onChange);
  latest.current = config.onChange;
  const hasChange = config.onChange !== undefined;
  const { placeholder, value, label, results } = config;
  useEffect(() => {
    registry?.set(owner, { placeholder, value, label, results, onChange: hasChange ? (v) => latest.current?.(v) : undefined });
  }, [registry, owner, placeholder, value, label, results, hasChange]);
  useEffect(() => () => registry?.remove(owner), [registry, owner]);
}

const fieldClass = 'flex h-11 w-full max-w-[672px] items-center gap-2.5 rounded-control border border-line bg-surface px-3.5 text-muted shadow-sm focus-within:ring-2 focus-within:ring-brand-600';
const inputClass = 'w-full bg-transparent text-base text-ink outline-none placeholder:text-muted';

/** The bordered search field; reads the page override from context. */
export function ShellSearchInput({ icon }: { icon: ReactNode }) {
  const c = useContext(ConfigCtx);
  const controlled = c?.value !== undefined && c.onChange !== undefined;
  const bind = useMemo(() => (controlled ? { value: c!.value, onChange: (e: ChangeEvent<HTMLInputElement>) => c!.onChange!(e.target.value) } : {}), [controlled, c]);
  if (c?.results) return <ComboboxField icon={icon} c={c} results={c.results} controlled={controlled} />;
  return (
    <label className={fieldClass}>
      {icon}
      <input key={controlled ? "c" : "u"} type="search" aria-label={c?.label ?? 'Tìm kiếm'} className={inputClass} placeholder={c?.placeholder ?? DEFAULT_SEARCH_PLACEHOLDER} {...bind} />
    </label>
  );
}

function ComboboxField({ icon, c, results, controlled }: { icon: ReactNode; c: ShellSearchConfig; results: ShellSearchResults; controlled: boolean }) {
  const uid = useId();
  const listId = `${uid}-listbox`;
  const optId = (i: number) => `${uid}-opt-${i}`;
  const [open, setOpen] = useState(false);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const { options } = results;
  const hasList = options.length > 0;
  const message = hasList ? undefined : results.errorText ?? results.emptyText;
  const expanded = open && (hasList || !!message);
  const tracked = expanded && activeKey !== null ? options.findIndex((o) => o.key === activeKey) : -1;
  const active = tracked >= 0 ? tracked : expanded && hasList && results.autoHighlightFirst ? 0 : -1;
  const setActive = (i: number) => setActiveKey(i >= 0 && i < options.length ? options[i].key : null);
  const select = (o: ShellSearchOption) => { setOpen(false); setActive(-1); results.onSelect(o); };
  useEffect(() => {
    const el = active >= 0 ? document.getElementById(optId(active)) : null;
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
  }, [active]);
  const optionEl = (o: ShellSearchOption, i: number) => (
    <li key={o.key} id={optId(i)} role="option" aria-selected={i === active}
      onMouseMove={() => setActive(i)} onClick={() => select(o)}
      className={cn('cursor-pointer px-4 py-2 text-sm text-ink', i === active && 'bg-slate-100')}>
      {results.renderOption ? results.renderOption(o, { active: i === active }) : o.label}
    </li>
  );
  // consecutive options sharing a `group` form one segment; ungrouped options are single segments
  const segments: { group?: string; items: number[] }[] = [];
  options.forEach((o, i) => {
    const last = segments[segments.length - 1];
    if (o.group !== undefined && last && last.group === o.group) last.items.push(i);
    else segments.push({ group: o.group, items: [i] });
  });
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return; // IME composition (Telex/VNI) owns these keys
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!hasList) return;
      e.preventDefault();
      setOpen(true);
      const n = options.length;
      setActive(e.key === 'ArrowDown' ? (active + 1) % n : (active <= 0 ? n - 1 : active - 1));
    } else if (e.key === 'Enter') {
      if (active >= 0) { e.preventDefault(); select(options[active]); }
    } else if (e.key === 'Escape') {
      if (expanded) { e.preventDefault(); setOpen(false); setActive(-1); }
    }
  };
  return (
    <div className="relative w-full max-w-[672px]" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) { setOpen(false); setActive(-1); } }}>
      <label className={cn(fieldClass, 'max-w-none')}>
        {icon}
        <input
          key={controlled ? 'c' : 'u'} type="search" role="combobox" aria-autocomplete="list" aria-haspopup="listbox"
          aria-expanded={expanded} aria-controls={expanded && hasList ? listId : undefined}
          aria-activedescendant={active >= 0 ? optId(active) : undefined}
          aria-label={c.label ?? 'Tìm kiếm'} className={inputClass} placeholder={c.placeholder ?? DEFAULT_SEARCH_PLACEHOLDER}
          {...(controlled ? { value: c.value } : {})}
          onChange={(e) => { setOpen(true); setActive(-1); if (controlled) c.onChange!(e.target.value); }}
          onFocus={() => { if (hasList) setOpen(true); }}
          onKeyDown={onKeyDown}
        />
      </label>
      {expanded && (
        <div data-testid="shell-search-results" onMouseDown={(e) => e.preventDefault()} className="absolute left-0 right-0 top-full z-30 mt-1 max-h-80 overflow-auto rounded-card border border-line bg-surface py-1 shadow-lg">
          {hasList ? (
            <ul id={listId} role="listbox" aria-label={results.listLabel ?? 'Kết quả tìm kiếm'}>
              {segments.map((seg) => seg.group === undefined ? optionEl(options[seg.items[0]], seg.items[0]) : (
                <li key={`g-${options[seg.items[0]].key}`} role="group" aria-labelledby={`${uid}-grp-${seg.items[0]}`}>
                  <div id={`${uid}-grp-${seg.items[0]}`} role="presentation" className="px-4 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-muted">{seg.group}</div>
                  <ul role="presentation">{seg.items.map((i) => optionEl(options[i], i))}</ul>
                </li>
              ))}
            </ul>
          ) : <p role={!hasList && results.errorText ? (results.errorRole ?? 'status') : 'status'} className="px-4 py-2 text-sm text-muted">{message}</p>}
        </div>
      )}
    </div>
  );
}
