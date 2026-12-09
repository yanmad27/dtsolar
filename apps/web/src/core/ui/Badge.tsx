import type { ReactNode } from 'react';
import { cn } from '../cn';
import { resolveStatus, toneClass, type StatusKind, type Tone } from '../status';

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cn('inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium', toneClass[tone], className)}>{children}</span>;
}

/** Maps a domain status id (severity, ticket, site) to its Vietnamese label and color. */
export function StatusBadge({ kind, value, className }: { kind: StatusKind; value: string; className?: string }) {
  const { label, tone } = resolveStatus(kind, value);
  return <Badge tone={tone} className={className}>{label}</Badge>;
}
