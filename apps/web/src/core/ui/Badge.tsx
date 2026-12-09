import type { ReactNode } from 'react';
import { AlertTriangle, Building2, CheckCircle2, Circle, Clock, Flag, Home, Info, PauseCircle, type LucideIcon } from 'lucide-react';
import { cn } from '../cn';
import { resolveStatus, toneClass, type StatusIcon, type StatusKind, type Tone } from '../status';

const icons: Record<StatusIcon, LucideIcon> = {
  alert: AlertTriangle, info: Info, flag: Flag, clock: Clock, check: CheckCircle2, pause: PauseCircle, building: Building2, home: Home, dot: Circle,
};

export type BadgeSize = 'sm' | 'md' | 'lg' | 'chip';

export function Badge({ tone = 'neutral', icon, children, className, size = 'md' }: { tone?: Tone; icon?: ReactNode; children: ReactNode; className?: string; /** `sm` = table chip (design scale: 11px, px-2, tight height); `chip` = dashboard-table chip (#148, design 07: 13px semibold, ≈26px tall); `lg` = panel-header chip (#140: 14px, px-3 py-1.5 ≈32px tall). Default `md` unchanged. */ size?: BadgeSize }) {
  return (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full', size === 'chip' ? 'px-2.5 py-[3px] text-[13px] font-semibold leading-5' : size === 'sm' ? 'px-2 py-px text-[11px] font-medium leading-5' : size === 'lg' ? 'px-3 py-1.5 text-sm font-medium' : 'px-2.5 py-0.5 text-xs font-medium', toneClass[tone], className)}>
      {icon && <span className="inline-flex shrink-0 [&>svg]:h-3.5 [&>svg]:w-3.5" aria-hidden="true">{icon}</span>}
      {children}
    </span>
  );
}

/** Maps a domain status id (severity, ticket, site, priority, customer type/status) to its Vietnamese label, color and icon. */
export function StatusBadge({ kind, value, icon = true, className, size }: { kind: StatusKind; value: string; /** `false` hides the leading icon. */ icon?: boolean; className?: string; size?: BadgeSize }) {
  const { label, tone, icon: key } = resolveStatus(kind, value);
  const Icon = icon && key ? icons[key] : undefined;
  return <Badge tone={tone} icon={Icon && <Icon />} className={className} size={size}>{label}</Badge>;
}
