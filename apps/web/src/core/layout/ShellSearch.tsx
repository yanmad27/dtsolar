'use client';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';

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
const SetterCtx = createContext<((c: ShellSearchConfig | null) => void) | null>(null);

export function ShellSearchProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<ShellSearchConfig | null>(null);
  return <SetterCtx.Provider value={setConfig}><ConfigCtx.Provider value={config}>{children}</ConfigCtx.Provider></SetterCtx.Provider>;
}

/**
 * Per-page override of the top-bar search. Call inside a page rendered in AppShell; the override is removed on unmount.
 * `onChange` may be an inline function: the latest one is always called.
 */
export function useShellSearch(config: ShellSearchConfig): void {
  const set = useContext(SetterCtx);
  const latest = useRef(config.onChange);
  latest.current = config.onChange;
  const hasChange = config.onChange !== undefined;
  const { placeholder, value, label } = config;
  useEffect(() => {
    set?.({ placeholder, value, label, onChange: hasChange ? (v) => latest.current?.(v) : undefined });
  }, [set, placeholder, value, label, hasChange]);
  useEffect(() => () => set?.(null), [set]);
}

/** The bordered search field; reads the page override from context. */
export function ShellSearchInput({ icon }: { icon: ReactNode }) {
  const c = useContext(ConfigCtx);
  const controlled = c?.value !== undefined && c.onChange !== undefined;
  const bind = useMemo(() => (controlled ? { value: c!.value, onChange: (e: ChangeEvent<HTMLInputElement>) => c!.onChange!(e.target.value) } : {}), [controlled, c]);
  return (
    <label className="flex h-11 w-full max-w-[460px] items-center gap-2.5 rounded-control border border-line bg-surface px-3.5 text-muted shadow-sm focus-within:ring-2 focus-within:ring-brand-600">
      {icon}
      <input key={controlled ? "c" : "u"} type="search" aria-label={c?.label ?? 'Tìm kiếm'} className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-muted" placeholder={c?.placeholder ?? DEFAULT_SEARCH_PLACEHOLDER} {...bind} />
    </label>
  );
}
