import type { ReactNode } from 'react';
import { AlertTriangle, Building2, CheckCircle2, Circle, Clock, Flag, Home, Info, PauseCircle, type LucideIcon } from 'lucide-react';
import { cn } from '../cn';
import { resolveStatus, toneClass, type StatusIcon, type StatusKind, type Tone } from '../status';

const icons: Record<StatusIcon, LucideIcon> = {
  alert: AlertTriangle, info: Info, flag: Flag, clock: Clock, check: CheckCircle2, pause: PauseCircle, building: Building2, home: Home, dot: Circle,
};

export type BadgeSize = 'sm' | 'md' | 'lg' | 'chip';

/** Opt-in dark chip text (design 04/07: near-black green, deep blue …) instead of the tinted label colour. */
const darkText: Record<Tone, string> = {
  neutral: 'text-slate-900', success: 'text-[#002400]', info: 'text-[#00239a]', warning: 'text-[#4a1d00]', danger: 'text-[#4c0505]',
};

/** Hollow status dot (design 04 "Tạm ngừng"): a ring in the current text colour. */
export function HollowDot() { return <span className="inline-block h-2.5 w-2.5 rounded-full border-[1.5px] border-current" />; }
export function SolidDot() { return <span className="inline-block h-2.5 w-2.5 rounded-full bg-current" />; }

export function Badge({ tone = 'neutral', icon, children, className, size = 'md', dark }: { tone?: Tone; /** Dark (near-black) label text instead of the tinted tone colour. Opt-in, default off. */ dark?: boolean; icon?: ReactNode; children: ReactNode; className?: string; /** `sm` = table chip (design scale: 11px, px-2, tight height); `chip` = dashboard-table chip (#148, design 07: 13px semibold, ≈26px tall); `lg` = panel-header chip (#140: 14px, px-3 py-1.5 ≈32px tall). Default `md` unchanged. */ size?: BadgeSize }) {
  return (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full', size === 'chip' ? 'px-2.5 py-[2.5px] text-[13px] font-medium leading-5' : size === 'sm' ? 'px-2 py-px text-[11px] font-medium leading-5' : size === 'lg' ? 'px-3 py-1.5 text-sm font-medium' : 'px-2.5 py-0.5 text-xs font-medium', dark ? `${toneClass[tone].split(' ').filter((c) => !c.startsWith('text-')).join(' ')} ${darkText[tone]}` : toneClass[tone], className)}>
      {icon && <span className="inline-flex shrink-0 [&>svg]:h-3.5 [&>svg]:w-3.5" aria-hidden="true">{icon}</span>}
      {children}
    </span>
  );
}

/** Maps a domain status id (severity, ticket, site, priority, customer type/status) to its Vietnamese label, color and icon. */
export function StatusBadge({ kind, value, icon = true, className, size, dark }: { kind: StatusKind; value: string; /** `false` hides the leading icon; `'hollow-dot'` / `'dot'` replace it with a ring / filled dot (design 04). */ icon?: boolean | 'hollow-dot' | 'dot'; className?: string; size?: BadgeSize; dark?: boolean }) {
  const { label, tone, icon: key } = resolveStatus(kind, value);
  const Icon = icon === true && key ? icons[key] : undefined;
  const lead = icon === 'hollow-dot' ? <HollowDot /> : icon === 'dot' ? <SolidDot /> : Icon && <Icon />;
  return <Badge tone={tone} icon={lead} className={className} size={size} dark={dark}>{label}</Badge>;
}
