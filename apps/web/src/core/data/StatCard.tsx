import type { CSSProperties, ReactNode } from 'react';
import { cn } from '../cn';
import { formatNumber } from '../format';
import { Badge } from '../ui/Badge';
import { LoadingSkeleton } from '../feedback/states';

export type StatTone = 'green' | 'blue' | 'teal' | 'red' | 'orange';
const tile: Record<StatTone, string> = {
  green: 'bg-brand-100 text-brand-700', blue: 'bg-sev-low-bg text-sev-low', teal: 'bg-teal-100 text-teal-700', red: 'bg-sev-high-bg text-sev-high', orange: 'bg-sev-medium-bg text-sev-medium',
};

export interface StatCardProps {
  label: string;
  value: ReactNode;
  /** Colour of the icon tile. Default green. */
  tone?: StatTone;
  /** Render the value in red (e.g. overdue count). */
  valueDanger?: boolean;
  /** Percent change vs previous period; sign decides arrow/color. */
  delta?: number;
  /** Absolute change. With `delta` renders "+3 (+14,3%)"; alone renders "+N". */
  deltaAbs?: number;
  deltaLabel?: string;
  /** A decrease is good (e.g. "Quá hạn"): swaps the colours, arrow direction is unchanged. */
  invertDelta?: boolean;
  icon?: ReactNode;
  simulated?: boolean;
  loading?: boolean;
  /** `compact` = narrow tiles (design 05, ~180px): p-3, 36px icon, one-line 11px delta with ellipsis + `title` tooltip. Default `comfortable` (unchanged). */
  density?: 'comfortable' | 'compact';
  /** Icon tile edge in px (design 07/04 ≈ 60, design 06 ≈ 58). Default: 44 comfortable / 36 compact. Opt-in. */
  tileSize?: number;
  /** Value font size in px (design 07/04 = 32, design 06 ≈ 36). Default 28 comfortable / 24 compact. Opt-in. */
  valueSize?: number;
  /** Solid (filled) icon glyph instead of outline (design 07/04/06). Opt-in. */
  solidIcon?: boolean;
  /** Font size (px) of the ▲/▼ delta glyph (design ≈ 11). Default 10.4. Opt-in. */
  deltaGlyphSize?: number;
  className?: string;
}

/** Signed vi-VN number with explicit `+` and the Unicode minus `−`. */
export function formatSigned(n: number, digits = 0): string {
  const body = formatNumber(Math.abs(n), digits);
  return n > 0 ? `+${body}` : n < 0 ? `−${body}` : body;
}

/** KPI card. Pass an already formatted `value` (use formatNumber/formatMWp…). */
export function StatCard({ label, value, tone = 'green', valueDanger, delta, deltaAbs, deltaLabel, invertDelta, icon, simulated, loading, density, className, tileSize, valueSize, solidIcon, deltaGlyphSize }: StatCardProps) {
  const change = delta ?? deltaAbs;
  const dir = change === undefined ? 0 : Math.sign(change);
  const good = invertDelta ? dir < 0 : dir > 0;
  const color = dir === 0 ? 'text-muted' : good ? 'text-brand-700' : 'text-sev-high';
  const parts = [deltaAbs !== undefined ? formatSigned(deltaAbs) : null, delta !== undefined ? `${deltaAbs !== undefined ? '(' : ''}${formatSigned(delta, 1)}%${deltaAbs !== undefined ? ')' : ''}` : null].filter(Boolean).join(' ');
  const compact = density === 'compact';
  const deltaText = [parts, deltaLabel].filter(Boolean).join(' ');
  return (
    <div className={cn('flex items-start rounded-card border border-line bg-surface shadow-card', compact ? 'gap-2.5 p-3' : tileSize ? 'gap-4 p-4' : 'gap-3 p-5', className)}>
      {icon && <span className={cn('flex shrink-0 items-center justify-center', tileSize ? 'rounded-[18px]' : 'rounded-xl', !tileSize && (compact ? 'h-9 w-9' : 'h-11 w-11'), !!tileSize && '[&>svg]:h-[var(--ic)] [&>svg]:w-[var(--ic)]', solidIcon && '[&>svg]:fill-current', tile[tone])}
        style={tileSize ? ({ width: tileSize, height: tileSize, '--ic': `${Math.round(tileSize * 0.54)}px` } as CSSProperties) : undefined} aria-hidden="true">{icon}</span>}
      <div className="min-w-0 flex-1">
        <p className={cn('text-muted', compact ? 'truncate text-[13px]' : 'text-sm')}>{label}</p>
        {loading ? <LoadingSkeleton lines={1} className="mt-3" /> : (
          <p className={cn('mt-0.5 font-bold leading-tight', !valueSize && (compact ? 'text-2xl' : 'text-[1.75rem]'), valueDanger ? 'text-sev-high' : 'text-ink')} style={valueSize ? { fontSize: valueSize } : undefined}>{value}</p>
        )}
        <div className={cn('mt-1 flex items-center gap-x-2', compact ? 'min-w-0 flex-nowrap overflow-hidden text-[11px]' : 'flex-wrap gap-y-1 text-xs')} title={compact && !loading && change !== undefined ? deltaText : undefined} data-delta-line={compact ? 'one' : undefined}>
          {!loading && change !== undefined && (
            <>
              <span className={cn('inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium', color)} data-delta={dir > 0 ? 'up' : dir < 0 ? 'down' : 'flat'}>
                {dir > 0 && <span aria-hidden="true" className={cn('leading-none', !deltaGlyphSize && 'text-[0.65rem]')} style={deltaGlyphSize ? { fontSize: deltaGlyphSize } : undefined}>▲</span>}
                {dir < 0 && <span aria-hidden="true" className={cn('leading-none', !deltaGlyphSize && 'text-[0.65rem]')} style={deltaGlyphSize ? { fontSize: deltaGlyphSize } : undefined}>▼</span>}
                {dir === 0 && delta === undefined ? '—' : parts}
              </span>
              {deltaLabel && <span className={cn('min-w-0 text-muted', compact && 'truncate whitespace-nowrap')}>{deltaLabel}</span>}
            </>
          )}
          {simulated && <Badge tone="warning">mô phỏng</Badge>}
        </div>
      </div>
    </div>
  );
}
