'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '../cn';
import { TraceIdLine } from './TraceId';

export type ToastTone = 'success' | 'error' | 'info';
/** `traceId` (optional) = request id of a failed API call; shown with a copy button. */
export interface ToastItem { id: number; title: string; description?: string; tone: ToastTone; traceId?: string }
export type ToastInput = Omit<ToastItem, 'id' | 'tone'> & { tone?: ToastTone; durationMs?: number };

/** An error toast with a trace id stays long enough to copy it. */
const TRACE_TOAST_MS = 15_000;

const toneBorder: Record<ToastTone, string> = { success: 'border-l-brand-600', error: 'border-l-sev-high', info: 'border-l-sev-low' };

/** Presentational list (live region). Used by ToastProvider; exported for tests/catalog. */
export function ToastList({ items, onDismiss }: { items: ToastItem[]; onDismiss: (id: number) => void }) {
  return (
    <div aria-live="polite" role="region" aria-label="Thông báo" className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-80 flex-col gap-2">
      {items.map((t) => (
        <div key={t.id} role={t.tone === 'error' ? 'alert' : 'status'} className={cn('pointer-events-auto flex items-start gap-2 rounded-control border border-line border-l-4 bg-surface p-3 shadow-pop', toneBorder[t.tone])}>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-ink">{t.title}</p>
            {t.description && <p className="text-xs text-muted">{t.description}</p>}
            {t.traceId && <TraceIdLine traceId={t.traceId} className="mt-1 justify-start" />}
          </div>
          <button type="button" aria-label="Đóng thông báo" onClick={() => onDismiss(t.id)} className="rounded p-0.5 text-muted hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}

interface ToastApi { toast: (t: ToastInput) => number; dismiss: (id: number) => void }
const Ctx = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const dismiss = useCallback((id: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setItems((l) => l.filter((t) => t.id !== id));
  }, []);
  const toast = useCallback((t: ToastInput) => {
    const id = ++seq.current;
    setItems((l) => [...l, { id, title: t.title, description: t.description, tone: t.tone ?? 'info', traceId: t.traceId }]);
    timers.current.set(id, setTimeout(() => dismiss(id), t.durationMs ?? (t.traceId && t.tone === 'error' ? TRACE_TOAST_MS : 5000)));
    return id;
  }, [dismiss]);
  useEffect(() => { const m = timers.current; return () => { m.forEach(clearTimeout); m.clear(); }; }, []);
  const api = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);
  return (
    <Ctx.Provider value={api}>
      {children}
      <ToastList items={items} onDismiss={dismiss} />
    </Ctx.Provider>
  );
}

export function useToast(): ToastApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useToast must be used inside ToastProvider');
  return v;
}
