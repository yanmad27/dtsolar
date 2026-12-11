'use client';
import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '../cn';

/** Muted "Mã theo dõi: <id>" line with a copy button, shown under an error so support can find the request. */
export function TraceIdLine({ traceId, className }: { traceId: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(traceId);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard unavailable: the id stays selectable */ }
  };
  return (
    <p data-trace-id className={cn('flex items-center justify-center gap-1 text-xs text-muted', className)}>
      <span>Mã theo dõi: <code className="select-all font-mono">{traceId}</code></span>
      <button type="button" aria-label="Sao chép mã theo dõi" onClick={copy} className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600">
        {copied ? <Check className="h-3 w-3" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
        <span>{copied ? 'Đã sao chép' : 'Sao chép'}</span>
      </button>
      <span role="status" className="sr-only">{copied ? 'Đã sao chép' : ''}</span>
    </p>
  );
}
