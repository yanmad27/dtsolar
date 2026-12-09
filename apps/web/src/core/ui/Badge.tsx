import type { ReactNode } from 'react';
import { AlertTriangle, Building2, CheckCircle2, Circle, Clock, Flag, Home, Info, PauseCircle, type LucideIcon } from 'lucide-react';
import { cn } from '../cn';
import { resolveStatus, toneClass, type StatusIcon, type StatusKind, type Tone } from '../status';

const icons: Record<StatusIcon, LucideIcon> = {
  alert: AlertTriangle, info: Info, flag: Flag, clock: Clock, check: CheckCircle2, pause: PauseCircle, building: Building2, home: Home, dot: Circle,
};

export function Badge({ tone = 'neutral', icon, children, className, size = 'md' }: { tone?: Tone; icon?: ReactNode; children: ReactNode; className?: string; /** `sm` = table chip (design 07: 13px bold, ≈26px tall); `lg` = panel-header chip (#140: 14px, px-3 py-1.5 ≈32px tall). Default `md` unchanged. */ size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full font-semibold', size === 'sm' ? 'px-2.5 py-[3px] text-[13px] leading-5' : size === 'lg' ? 'px-3 py-1.5 text-sm' : 'px-2.5 py-0.5 text-xs', toneClass[tone], className)}>
      {icon && <span className="inline-flex shrink-0 [&>svg]:h-3.5 [&>svg]:w-3.5" aria-hidden="true">{icon}</span>}
      {children}
    </span>
  );
}

/** Maps a domain status id (severity, ticket, site, priority, customer type/status) to its Vietnamese label, color and icon. */
export function StatusBadge({ kind, value, icon = true, className, size }: { kind: StatusKind; value: string; /** `false` hides the leading icon. */ icon?: boolean; className?: string; size?: 'sm' | 'md' | 'lg' }) {
  const { label, tone, icon: key } = resolveStatus(kind, value);
  const Icon = icon && key ? icons[key] : undefined;
  return <Badge tone={tone} icon={Icon && <Icon />} className={className} size={size}>{label}</Badge>;
}
