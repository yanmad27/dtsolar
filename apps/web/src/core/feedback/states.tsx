import type { ReactNode } from 'react';
import { AlertTriangle, Inbox } from 'lucide-react';
import { cn } from '../cn';
import { Button } from '../ui/Button';
import { TraceIdLine } from './TraceId';

export function EmptyState({ title = 'Chưa có dữ liệu', description, action, className }: { title?: string; description?: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center gap-2 px-4 py-10 text-center', className)}>
      <Inbox className="h-8 w-8 text-muted" aria-hidden="true" />
      <p className="text-sm font-medium text-ink">{title}</p>
      {description && <p className="max-w-sm text-xs text-muted">{description}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ title = 'Không thể tải dữ liệu', message, onRetry, traceId, className }: { title?: string; message?: string; onRetry?: () => void; traceId?: string; className?: string }) {
  return (
    <div role="alert" className={cn('flex flex-col items-center gap-2 px-4 py-10 text-center', className)}>
      <AlertTriangle className="h-8 w-8 text-sev-high" aria-hidden="true" />
      <p className="text-sm font-medium text-ink">{title}</p>
      {message && <p className="max-w-sm text-xs text-muted">{message}</p>}
      {traceId && <TraceIdLine traceId={traceId} />}
      {onRetry && <Button variant="secondary" size="sm" onClick={onRetry}>Thử lại</Button>}
    </div>
  );
}

/** Pulsing placeholder lines. `variant="block"` for a single box (cards/charts). */
export function LoadingSkeleton({ lines = 3, variant = 'lines', className }: { lines?: number; variant?: 'lines' | 'block'; className?: string }) {
  return (
    <div role="status" aria-busy="true" aria-label="Đang tải" className={cn('animate-pulse', className)}>
      {variant === 'block' ? (
        <div className="h-full min-h-24 w-full rounded-control bg-slate-200" />
      ) : (
        <div className="flex flex-col gap-2">
          {Array.from({ length: lines }, (_, i) => (
            <div key={i} data-skeleton-line className={cn('h-4 rounded bg-slate-200', i === lines - 1 && lines > 1 ? 'w-2/3' : 'w-full')} />
          ))}
        </div>
      )}
    </div>
  );
}
