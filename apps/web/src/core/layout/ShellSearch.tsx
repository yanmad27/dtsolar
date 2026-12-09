'use client';
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';

export const DEFAULT_SEARCH_PLACEHOLDER = 'Tìm kiếm khách hàng, công trình, thiết bị…';

export interface ShellSearchConfig {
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
  const { placeholder, value, label } = config;
  useEffect(() => {
    registry?.set(owner, { placeholder, value, label, onChange: hasChange ? (v) => latest.current?.(v) : undefined });
  }, [registry, owner, placeholder, value, label, hasChange]);
  useEffect(() => () => registry?.remove(owner), [registry, owner]);
}

/** The bordered search field; reads the page override from context. */
export function ShellSearchInput({ icon }: { icon: ReactNode }) {
  const c = useContext(ConfigCtx);
  const controlled = c?.value !== undefined && c.onChange !== undefined;
  const bind = useMemo(() => (controlled ? { value: c!.value, onChange: (e: ChangeEvent<HTMLInputElement>) => c!.onChange!(e.target.value) } : {}), [controlled, c]);
  return (
    <label className="flex h-11 w-full max-w-[672px] items-center gap-2.5 rounded-control border border-line bg-surface px-3.5 text-muted shadow-sm focus-within:ring-2 focus-within:ring-brand-600">
      {icon}
      <input key={controlled ? "c" : "u"} type="search" aria-label={c?.label ?? 'Tìm kiếm'} className="w-full bg-transparent text-base text-ink outline-none placeholder:text-muted" placeholder={c?.placeholder ?? DEFAULT_SEARCH_PLACEHOLDER} {...bind} />
    </label>
  );
}
