'use client';
import type { ReactNode } from 'react';
import { Bar, BarChart as RBarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, LineChart as RLineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { colors } from '../tokens';
import { Badge } from '../ui/Badge';
import { formatDate, formatNumber } from '../format';

export interface Series { key: string; label: string; color?: string }
const palette = [colors.brand, colors.severity.low, colors.severity.medium, colors.severity.high, '#7c3aed', '#0891b2'];
const seriesColor = (s: Series, i: number) => s.color ?? palette[i % palette.length];

/** Tick/tooltip formatters, exported for tests and custom charts. */
export const chartFormat = {
  value: (v: unknown, digits = 2) => (typeof v === 'number' ? formatNumber(v, v % 1 === 0 ? 0 : digits) : String(v ?? '–')),
  x: (v: unknown, xType: 'date' | 'category', short = false) => {
    if (xType !== 'date') return String(v ?? '');
    const full = formatDate(typeof v === 'string' || v instanceof Date ? v : null);
    return short ? full.slice(0, 5) : full; // dd/MM/yyyy -> dd/MM (axis ticks only)
  },
};

interface FrameProps { title: string; unit?: string; simulated?: boolean; height?: number; label: string; children: ReactNode }
function Frame({ title, unit, simulated, height = 260, label, children }: FrameProps) {
  return (
    <figure aria-label={label} className="m-0">
      {(title || simulated) && (
        <figcaption className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink">
          {title}{unit && <span className="font-normal text-muted">({unit})</span>}
          {simulated && <Badge tone="warning">mô phỏng</Badge>}
        </figcaption>
      )}
      <div style={{ height }}>{children}</div>
    </figure>
  );
}

export interface XYChartProps {
  data: Array<Record<string, string | number | null>>;
  xKey: string;
  series: Series[];
  xType?: 'date' | 'category';
  /** Required: names the chart for readers and assistive tech. */
  title: string;
  unit?: string;
  /** Date ticks as dd/MM instead of dd/MM/yyyy (tooltip stays full). */
  shortDate?: boolean;
  simulated?: boolean;
  height?: number;
}

export function LineChart({ data, xKey, series, xType = 'category', shortDate, title, unit, simulated, height }: XYChartProps) {
  return (
    <Frame title={title} unit={unit} simulated={simulated} height={height} label={title}>
      <ResponsiveContainer width="100%" height="100%">
        <RLineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={colors.line} strokeDasharray="3 3" />
          <XAxis dataKey={xKey} tickFormatter={(v) => chartFormat.x(v, xType, shortDate)} tick={{ fontSize: 12, fill: colors.muted }} />
          <YAxis tickFormatter={(v) => chartFormat.value(v, 1)} tick={{ fontSize: 12, fill: colors.muted }} width={56} />
          <Tooltip labelFormatter={(v) => chartFormat.x(v, xType)} formatter={(v) => chartFormat.value(v)} />
          {series.length > 1 && <Legend wrapperStyle={{ fontSize: 14 }} />}
          {series.map((s, i) => <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={seriesColor(s, i)} strokeWidth={2} dot={false} isAnimationActive={false} />)}
        </RLineChart>
      </ResponsiveContainer>
    </Frame>
  );
}

export function BarChart({ data, xKey, series, xType = 'category', shortDate, title, unit, simulated, height }: XYChartProps) {
  return (
    <Frame title={title} unit={unit} simulated={simulated} height={height} label={title}>
      <ResponsiveContainer width="100%" height="100%">
        <RBarChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={colors.line} strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey={xKey} tickFormatter={(v) => chartFormat.x(v, xType, shortDate)} tick={{ fontSize: 12, fill: colors.muted }} />
          <YAxis tickFormatter={(v) => chartFormat.value(v, 1)} tick={{ fontSize: 12, fill: colors.muted }} width={56} />
          <Tooltip labelFormatter={(v) => chartFormat.x(v, xType)} formatter={(v) => chartFormat.value(v)} />
          {series.length > 1 && <Legend wrapperStyle={{ fontSize: 14 }} />}
          {series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.label} fill={seriesColor(s, i)} radius={[3, 3, 0, 0]} isAnimationActive={false} />)}
        </RBarChart>
      </ResponsiveContainer>
    </Frame>
  );
}

export interface DonutDatum { name: string; value: number; color?: string }
export function DonutChart({ data, title, unit, simulated, height }: { data: DonutDatum[]; title: string; unit?: string; simulated?: boolean; height?: number }) {
  return (
    <Frame title={title} unit={unit} simulated={simulated} height={height} label={title}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius="55%" outerRadius="80%" paddingAngle={2} isAnimationActive={false}>
            {data.map((d, i) => <Cell key={d.name} fill={d.color ?? palette[i % palette.length]} />)}
          </Pie>
          <Tooltip formatter={(v) => chartFormat.value(v)} />
          <Legend wrapperStyle={{ fontSize: 14 }} />
        </PieChart>
      </ResponsiveContainer>
    </Frame>
  );
}

export interface ComboChartProps extends Omit<XYChartProps, 'series' | 'unit'> {
  /** Columns on the left Y axis. */
  bars: Series[];
  /** Lines on the right Y axis. */
  lines: Series[];
  barUnit?: string;
  lineUnit?: string;
}

/** Bars (left axis) + lines (right axis), e.g. energy (MWh) with PR (%). */
/** Tooltip formatter for ComboChart: appends the unit of the series' axis, looked up by dataKey. */
export function comboTooltipFormatter(bars: Series[], lines: Series[], barUnit?: string, lineUnit?: string) {
  return (v: unknown, _name: unknown, item?: { dataKey?: unknown }) => {
    const key = String(item?.dataKey ?? '');
    const unit = bars.some((s) => s.key === key) ? barUnit : lines.some((s) => s.key === key) ? lineUnit : undefined;
    return `${chartFormat.value(v)}${unit ? ` ${unit}` : ''}`;
  };
}

export function ComboChart({ data, xKey, bars, lines, xType = 'category', shortDate, title, barUnit, lineUnit, simulated, height }: ComboChartProps) {
  const unit = [barUnit, lineUnit].filter(Boolean).join(' / ') || undefined;
  return (
    <Frame title={title} unit={unit} simulated={simulated} height={height} label={title}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={colors.line} strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey={xKey} tickFormatter={(v) => chartFormat.x(v, xType, shortDate)} tick={{ fontSize: 12, fill: colors.muted }} />
          <YAxis yAxisId="left" label={barUnit ? { value: barUnit, angle: -90, position: 'insideLeft', fontSize: 12, fill: colors.muted } : undefined} tickFormatter={(v) => chartFormat.value(v, 1)} tick={{ fontSize: 12, fill: colors.muted }} width={56} />
          <YAxis yAxisId="right" orientation="right" label={lineUnit ? { value: lineUnit, angle: 90, position: 'insideRight', fontSize: 12, fill: colors.muted } : undefined} tickFormatter={(v) => chartFormat.value(v, 1)} tick={{ fontSize: 12, fill: colors.muted }} width={48} />
          <Tooltip labelFormatter={(v) => chartFormat.x(v, xType)} formatter={comboTooltipFormatter(bars, lines, barUnit, lineUnit)} />
          <Legend wrapperStyle={{ fontSize: 14 }} />
          {bars.map((s) => <Bar key={s.key} yAxisId="left" dataKey={s.key} name={s.label} fill={s.color ?? colors.brand} fillOpacity={0.45} radius={[3, 3, 0, 0]} isAnimationActive={false} />)}
          {lines.map((s, i) => <Line key={s.key} yAxisId="right" type="monotone" dataKey={s.key} name={s.label} stroke={seriesColor(s, i + 1)} strokeWidth={2} dot={false} isAnimationActive={false} />)}
        </ComposedChart>
      </ResponsiveContainer>
    </Frame>
  );
}
