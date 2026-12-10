'use client';
import { useId, type ReactNode } from 'react';
import { Area, Bar, BarChart as RBarChart, LabelList, CartesianGrid, Cell, ComposedChart, Legend, Line, LineChart as RLineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { colors } from '../tokens';
import { cn } from '../cn';
import { Badge } from '../ui/Badge';
import { formatDate, formatNumber, formatPercent } from '../format';

export interface Series { key: string; label: string; color?: string }
const palette = [colors.brand, colors.severity.low, colors.severity.medium, colors.severity.high, '#7c3aed', '#0891b2'];
const seriesColor = (s: Series, i: number) => s.color ?? palette[i % palette.length];

/** Opt-in axis/grid look (design parity). Every field defaults to the original look. */
export interface AxisLook {
  /** Tick label font size px (default 12) and colour (default muted). */
  tickSize?: number;
  tickColor?: string;
  /** Tick marks on the axes (default true). */
  tickLines?: boolean;
  /** Gap between tick labels and the axis line px (recharts default 2). */
  tickMargin?: number;
  /** Axis line colour (default recharts grey). */
  axisColor?: string;
  /** Grid: `dashed` (default) or `solid`; `gridColor` overrides the line colour. */
  gridStyle?: 'dashed' | 'solid';
  gridColor?: string;
  /** Rotated axis title font size px (default 12) and colour (default muted). */
  axisTitleSize?: number;
  axisTitleColor?: string;
}
const axisProps = (l: AxisLook) => ({
  tick: { fontSize: l.tickSize ?? 12, fill: l.tickColor ?? colors.muted },
  ...(l.tickLines === false ? { tickLine: false } : {}),
  ...(l.tickMargin !== undefined ? { tickMargin: l.tickMargin } : {}),
  ...(l.axisColor ? { axisLine: { stroke: l.axisColor } } : {}),
});
const gridProps = (l: AxisLook) => ({ stroke: l.gridColor ?? colors.line, ...(l.gridStyle === 'solid' ? {} : { strokeDasharray: '3 3' }) });

/** Tick/tooltip formatters, exported for tests and custom charts. */
export const chartFormat = {
  value: (v: unknown, digits = 2) => (typeof v === 'number' ? formatNumber(v, v % 1 === 0 ? 0 : digits) : String(v ?? '–')),
  x: (v: unknown, xType: 'date' | 'category', short = false) => {
    if (xType !== 'date') return String(v ?? '');
    const full = formatDate(typeof v === 'string' || v instanceof Date ? v : null);
    return short ? full.slice(0, 5) : full; // dd/MM/yyyy -> dd/MM (axis ticks only)
  },
};

/** Text alternative: every value with its unit, rendered as a visually hidden table linked via aria-describedby. */
export interface ChartTable { head: string[]; rows: string[][] }
const withUnit = (v: unknown, unit?: string) => `${chartFormat.value(v, 1)}${unit ? ` ${unit}` : ''}`;
/** Builds the table for x/y charts: one row per x, one column per series (value + unit). */
export function xyTable(data: Array<Record<string, string | number | null>>, xKey: string, xType: 'date' | 'category', cols: Array<{ key: string; label: string; unit?: string }>): ChartTable {
  return { head: ['', ...cols.map((c) => c.label)], rows: data.map((r) => [chartFormat.x(r[xKey], xType), ...cols.map((c) => withUnit(r[c.key], c.unit))]) };
}

interface FrameProps { title: string; unit?: string; simulated?: boolean; height?: number; label: string; header?: ReactNode; table?: ChartTable; children: ReactNode }
function Frame({ title, unit, simulated, height = 260, label, header, table, children }: FrameProps) {
  const tid = useId();
  return (
    <figure aria-label={label} aria-describedby={table ? tid : undefined} className="m-0">
      {(title || simulated || header) && (
        <figcaption className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink">
          {title}{unit && <span className="font-normal text-muted">({unit})</span>}
          {simulated && <Badge tone="warning">mô phỏng</Badge>}
          {header && <span className="ml-auto font-normal">{header}</span>}
        </figcaption>
      )}
      <div style={{ height }}>{children}</div>
      {table && (
        <table id={tid} data-testid="chart-table" className="sr-only">
          <caption>{label}</caption>
          <thead><tr>{table.head.map((h, i) => <th key={i} scope="col">{h}</th>)}</tr></thead>
          <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => (j === 0 ? <th key={j} scope="row">{c}</th> : <td key={j}>{c}</td>))}</tr>)}</tbody>
        </table>
      )}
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
  /** Accessible name when `title` is empty/hidden (default: `title`). */
  ariaLabel?: string;
  /** Tooltip row text, e.g. `(v, name) => `${name}: ${v}``; replaces the default `name : value` row. */
  tooltipFormatter?: (value: unknown, name: string) => string;
}

const tipFormatter = (f: ((value: unknown, name: string) => string) | undefined) => f ? (v: unknown, name: unknown) => [f(v, String(name ?? '')), ''] as [string, string] : (v: unknown) => chartFormat.value(v);

export function LineChart({ data, xKey, series, xType = 'category', shortDate, title, unit, simulated, height, ariaLabel, tooltipFormatter, lineWidth = 2 }: XYChartProps & { /** Line weight in px (default 2). */ lineWidth?: number }) {
  return (
    <Frame title={title} unit={unit} simulated={simulated} height={height} label={ariaLabel ?? title} table={xyTable(data, xKey, xType, series.map((x) => ({ ...x, unit })))}>
      <ResponsiveContainer width="100%" height="100%">
        <RLineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={colors.line} strokeDasharray="3 3" />
          <XAxis dataKey={xKey} tickFormatter={(v) => chartFormat.x(v, xType, shortDate)} tick={{ fontSize: 12, fill: colors.muted }} />
          <YAxis tickFormatter={(v) => chartFormat.value(v, 1)} tick={{ fontSize: 12, fill: colors.muted }} width={56} />
          <Tooltip labelFormatter={(v) => chartFormat.x(v, xType)} formatter={tipFormatter(tooltipFormatter)} />
          {series.length > 1 && <Legend wrapperStyle={{ fontSize: 14 }} />}
          {series.map((s, i) => <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={seriesColor(s, i)} strokeWidth={lineWidth} dot={false} isAnimationActive={false} />)}
        </RLineChart>
      </ResponsiveContainer>
    </Frame>
  );
}

export function BarChart({ data, xKey, series, xType = 'category', shortDate, title, unit, simulated, height, ariaLabel, tooltipFormatter }: XYChartProps) {
  return (
    <Frame title={title} unit={unit} simulated={simulated} height={height} label={ariaLabel ?? title} table={xyTable(data, xKey, xType, series.map((x) => ({ ...x, unit })))}>
      <ResponsiveContainer width="100%" height="100%">
        <RBarChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={colors.line} strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey={xKey} tickFormatter={(v) => chartFormat.x(v, xType, shortDate)} tick={{ fontSize: 12, fill: colors.muted }} />
          <YAxis tickFormatter={(v) => chartFormat.value(v, 1)} tick={{ fontSize: 12, fill: colors.muted }} width={56} />
          <Tooltip labelFormatter={(v) => chartFormat.x(v, xType)} formatter={tipFormatter(tooltipFormatter)} />
          {series.length > 1 && <Legend wrapperStyle={{ fontSize: 14 }} />}
          {series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.label} fill={seriesColor(s, i)} radius={[3, 3, 0, 0]} isAnimationActive={false} />)}
        </RBarChart>
      </ResponsiveContainer>
    </Frame>
  );
}

export interface DonutDatum { name: string; value: number; color?: string; /** Legend swatch colour when it differs from the ring segment (default: `color`). */ legendColor?: string }

/** Shares in tenths of a percent (largest-remainder), summing to exactly 1000 when total > 0. */
function donutTenths(values: number[]): number[] {
  const total = values.reduce((n, v) => n + v, 0);
  if (total <= 0) return values.map(() => 0);
  const raw = values.map((v) => (v / total) * 1000);
  const out = raw.map(Math.floor);
  let left = 1000 - out.reduce((n, v) => n + v, 0);
  raw.map((r, i) => ({ i, f: r - Math.floor(r) })).sort((x, y) => y.f - x.f || x.i - y.i).forEach(({ i }) => { if (left-- > 0) out[i] += 1; });
  return out;
}
/** Percent share of `values[i]`, `82,3%`; largest-remainder so all shares sum to exactly 100,0%. */
export function donutPercent(values: number[], i: number, percents?: number[]): string {
  return formatPercent(percents?.[i] ?? donutTenths(values)[i] / 10, 1);
}
/** Legend value text: `130 (82,3%)`. */
export function donutLegendText(values: number[], i: number, percents?: number[]): string {
  return `${formatNumber(values[i], 0)} (${donutPercent(values, i, percents)})`;
}

export interface DonutChartProps {
  data: DonutDatum[];
  title: string;
  unit?: string;
  simulated?: boolean;
  height?: number;
  /** Centre text, e.g. `{ value: '158', caption: 'công trình' }`. `true` = total + `centerCaption`. */
  center?: { value: string; caption?: string };
  /** Percent labels on the segments (e.g. `82,3%`). */
  segmentLabels?: boolean;
  /** `right`: legend with name and `count (percent)` beside the ring; `bottom`: default recharts legend. */
  legend?: 'bottom' | 'right';
  /** `default`: original radii (55 %/80 %, 2° gap). `wide`: thicker ring (52 %/98 %, no gap) as in design 07. */
  ring?: 'default' | 'wide';
  /** Authored percentages shown as given (segment labels, legend, text alternative) instead of computed shares. */
  percents?: number[];
  /** Accessible name when `title` is empty/hidden (default: `title`). */
  ariaLabel?: string;
  /** Ring radii in % of the chart radius, overrides `ring` (e.g. `[45, 98]`). */
  ringRadii?: [number, number];
  /** In-segment label font size in px (default 11). */
  segmentLabelSize?: number;
  /** Right legend: name font size px / weight, value font size px (defaults: text-sm, 600). */
  legendNameSize?: number;
  legendNameWeight?: number;
  legendValueSize?: number;
  /** Right legend spacing px: `gap` ring↔legend (default 16), `itemGap` between entries (default 12), `offsetY` vertical shift (default 0). */
  legendLayout?: { gap?: number; itemGap?: number; offsetY?: number };
  /** Text colour for the centre text and right legend (default ink). */
  textColor?: string;
  /** Segment outline colour (default recharts white 1 px); `none` removes it. */
  segmentStroke?: string;
  /** Legend swatch side px (default 12). */
  legendSwatchSize?: number;
  /** Segments run clockwise from 12 o'clock (default: recharts' counter-clockwise from 3 o'clock). */
  fromTop?: boolean;
}

const RAD = Math.PI / 180;
export function DonutChart({ data, title, unit, simulated, height, center, segmentLabels, legend = 'bottom', ring = 'default', percents, ariaLabel, ringRadii, segmentLabelSize = 11, legendNameSize, legendNameWeight, legendValueSize, legendSwatchSize, legendLayout, textColor, segmentStroke, fromTop }: DonutChartProps) {
  const total = data.reduce((n, d) => n + d.value, 0);
  const values = data.map((d) => d.value);
  const fill = (d: DonutDatum, i: number) => d.color ?? palette[i % palette.length];
  const renderLabel = (p: { index: number; cx: number; cy: number; midAngle: number; innerRadius: number; outerRadius: number; value: number }) => {
    if (total > 0 && p.value / total < 0.04) return <g />;
    const r = p.innerRadius + (p.outerRadius - p.innerRadius) / 2;
    return (
      <text x={p.cx + r * Math.cos(-p.midAngle * RAD)} y={p.cy + r * Math.sin(-p.midAngle * RAD)} fill="#fff" fontSize={segmentLabelSize} fontWeight={600} textAnchor="middle" dominantBaseline="central">
        {donutPercent(values, p.index, percents)}
      </text>
    );
  };
  const ringEl = (
    <ResponsiveContainer width="100%" height="100%">
      <PieChart>
        <Pie data={data} dataKey="value" {...(fromTop ? { startAngle: 90, endAngle: -270 } : {})} {...(segmentStroke ? { stroke: segmentStroke } : {})} nameKey="name" innerRadius={ringRadii ? `${ringRadii[0]}%` : ring === 'wide' ? '52%' : '55%'} outerRadius={ringRadii ? `${ringRadii[1]}%` : ring === 'wide' ? '98%' : '80%'} paddingAngle={ring === 'wide' ? 0 : 2} isAnimationActive={false} label={segmentLabels ? renderLabel : undefined} labelLine={false}>
          {data.map((d, i) => <Cell key={d.name} fill={fill(d, i)} />)}
        </Pie>
        <Tooltip formatter={(v) => chartFormat.value(v)} />
        {legend === 'bottom' && <Legend wrapperStyle={{ fontSize: 14 }} />}
      </PieChart>
    </ResponsiveContainer>
  );
  return (
    <Frame title={title} unit={unit} simulated={simulated} height={height} label={ariaLabel ?? title}
      table={{ head: ['', unit ? `Giá trị (${unit})` : 'Giá trị', 'Tỷ lệ'], rows: data.map((d, i) => [d.name, formatNumber(d.value, 0), donutPercent(values, i, percents)]) }}>
      <div className="flex h-full items-center gap-4" style={legendLayout?.gap !== undefined ? { gap: legendLayout.gap } : undefined}>
        <div className="relative h-full min-w-0 flex-1">
          {ringEl}
          {center && (
            <div data-testid="donut-center" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-2xl font-bold text-ink" style={{ color: textColor }}>{center.value}</span>
              {center.caption && <span className="text-sm text-ink" style={{ color: textColor }}>{center.caption}</span>}
            </div>
          )}
        </div>
        {legend === 'right' && (
          <ul data-testid="donut-legend" className="m-0 flex list-none flex-col gap-3 p-0 text-sm" style={legendLayout ? { ...(legendLayout.itemGap !== undefined ? { gap: legendLayout.itemGap } : {}), ...(legendLayout.offsetY ? { transform: `translateY(${legendLayout.offsetY}px)` } : {}) } : undefined}>
            {data.map((d, i) => (
              <li key={d.name} className="flex items-start gap-2" aria-label={`${d.name}: ${donutLegendText(values, i, percents)}`}>
                <span aria-hidden className={cn('inline-block shrink-0 rounded-sm', legendSwatchSize ? '' : 'mt-1 size-3')} style={{ background: d.legendColor ?? fill(d, i), ...(legendSwatchSize ? { width: legendSwatchSize, height: legendSwatchSize } : {}) }} />
                <span><span className={legendNameWeight ? 'block text-ink' : 'block font-semibold text-ink'} style={{ fontSize: legendNameSize, fontWeight: legendNameWeight, color: textColor }}>{d.name}</span><span className="text-ink" style={{ fontSize: legendValueSize, color: textColor }}>{donutLegendText(values, i, percents)}</span></span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Frame>
  );
}

export interface ComboChartProps extends Omit<XYChartProps, 'series' | 'unit'>, AxisLook {
  /** Line weight in px (default 2). */
  lineWidth?: number;
  /** Columns on the left Y axis. */
  bars: Series[];
  /** Lines on the right Y axis. */
  lines: Series[];
  barUnit?: string;
  lineUnit?: string;
  /** Axis titles (rotated). Defaults to the unit when omitted. */
  barAxisTitle?: string;
  lineAxisTitle?: string;
  /** Fixed axis ranges, e.g. `[0, 70]` and `[70, 100]`. */
  barDomain?: [number, number];
  lineDomain?: [number, number];
  /** Number of Y ticks (e.g. 8 for 0–70 step 10, 7 for 70–100 step 5). */
  barTickCount?: number;
  lineTickCount?: number;
  /** Value label above each bar (vi-VN, 1 decimal). */
  barLabels?: boolean;
  /** White-filled dot markers on the lines. */
  lineMarkers?: boolean;
  /** Content right-aligned in the header row (e.g. a total). */
  header?: ReactNode;
  /** Vertical green gradient on the bars instead of the flat 45 % fill. */
  barGradient?: boolean;
  /** Bar value label font size px (default 12) and weight (default 600). */
  barLabelSize?: number;
  barLabelWeight?: number;
  /** Dot radius for `lineMarkers` (default 4). */
  markerRadius?: number;
  /** Bar gradient colours top → bottom, evenly spaced, fully opaque (with `barGradient`; default: brand at 55 % → 30 % opacity). */
  barGradientColors?: string[];
  /** Bar value label colour (default ink). */
  barLabelColor?: string;
  /** Gap between bar groups as a share of the category width, e.g. `'19%'` (recharts default 10 %). */
  barCategoryGap?: string | number;
  /** Legend text colour and size px (default: series colour, 14). */
  legendColor?: string;
  legendSize?: number;
  /** Y tick interval; `0` shows every tick (disables recharts' overlap avoidance). Default: recharts auto. */
  yTickInterval?: number | 'preserveStart' | 'preserveEnd' | 'preserveStartEnd' | 'equidistantPreserveStart';
  /** Right Y axis width px (default 48). */
  yAxisWidthRight?: number;
  /** Left Y axis width px (default 56). */
  yAxisWidth?: number;
}

/** Bar value label, `52,1`. */
export const comboBarLabel = (v: unknown) => chartFormat.value(v, 1);

/** Bars (left axis) + lines (right axis), e.g. energy (MWh) with PR (%). */
/** Tooltip formatter for ComboChart: appends the unit of the series' axis, looked up by dataKey. */
export function comboTooltipFormatter(bars: Series[], lines: Series[], barUnit?: string, lineUnit?: string) {
  return (v: unknown, _name: unknown, item?: { dataKey?: unknown }) => {
    const key = String(item?.dataKey ?? '');
    const unit = bars.some((s) => s.key === key) ? barUnit : lines.some((s) => s.key === key) ? lineUnit : undefined;
    return `${chartFormat.value(v)}${unit ? ` ${unit}` : ''}`;
  };
}

export function ComboChart({ data, xKey, bars, lines, xType = 'category', shortDate, title, barUnit, lineUnit, barAxisTitle, lineAxisTitle, barDomain, lineDomain, barTickCount, lineTickCount, barLabels, lineMarkers, header, simulated, height, ariaLabel, tooltipFormatter, lineWidth = 2, barGradient, barLabelSize = 12, barLabelWeight = 600, markerRadius = 4, barGradientColors, barLabelColor, barCategoryGap, legendColor, legendSize = 14, yAxisWidth = 56, yAxisWidthRight = 48, yTickInterval, ...look }: ComboChartProps) {
  const ax = axisProps(look);
  const titleStyle = { fontSize: look.axisTitleSize ?? 12, fill: look.axisTitleColor ?? colors.muted, ...(look.axisTitleSize ? { style: { textAnchor: 'middle' } } : {}) };
  const yInterval = yTickInterval;
  const gid = `bar-${useId().replace(/:/g, '')}`;
  const lt = barAxisTitle ?? barUnit;
  const rt = lineAxisTitle ?? lineUnit;
  const unit = barAxisTitle || lineAxisTitle ? undefined : [barUnit, lineUnit].filter(Boolean).join(' / ') || undefined;
  return (
    <Frame title={title} unit={unit} simulated={simulated} height={height} label={ariaLabel ?? title} header={header}
      table={xyTable(data, xKey, xType, [...bars.map((x) => ({ ...x, unit: barUnit })), ...lines.map((x) => ({ ...x, unit: lineUnit }))])}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap={barCategoryGap}>
          <CartesianGrid {...gridProps(look)} vertical={false} />
          <XAxis dataKey={xKey} tickFormatter={(v) => chartFormat.x(v, xType, shortDate)} {...ax} />
          <YAxis yAxisId="left" interval={yInterval} domain={barDomain} tickCount={barTickCount} label={lt ? { value: lt, angle: -90, position: 'insideLeft', ...titleStyle } : undefined} tickFormatter={(v) => chartFormat.value(v, 1)} {...ax} width={yAxisWidth} />
          <YAxis yAxisId="right" orientation="right" interval={yInterval} domain={lineDomain} tickCount={lineTickCount} label={rt ? { value: rt, angle: 90, position: 'insideRight', ...titleStyle } : undefined} tickFormatter={(v) => `${chartFormat.value(v, 1)}${lineUnit === '%' ? '%' : ''}`} {...ax} width={yAxisWidthRight} />
          <Tooltip labelFormatter={(v) => chartFormat.x(v, xType)} formatter={tooltipFormatter ? tipFormatter(tooltipFormatter) : comboTooltipFormatter(bars, lines, barUnit, lineUnit)} />
          {barGradient && <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">{barGradientColors && barGradientColors.length > 1
            ? barGradientColors.map((c, i) => <stop key={i} offset={`${(i / (barGradientColors.length - 1)) * 100}%`} stopColor={c} />)
            : <><stop offset="0%" stopColor={colors.brand} stopOpacity={0.55} /><stop offset="100%" stopColor={colors.brand} stopOpacity={0.3} /></>}</linearGradient></defs>}
          <Legend wrapperStyle={{ fontSize: legendSize }} formatter={legendColor ? (v: string) => <span style={{ color: legendColor }}>{v}</span> : undefined} />
          {bars.map((s) => <Bar key={s.key} yAxisId="left" dataKey={s.key} name={s.label} fill={barGradient ? `url(#${gid})` : (s.color ?? colors.brand)} fillOpacity={barGradient ? 1 : 0.45} radius={[3, 3, 0, 0]} isAnimationActive={false}>{barLabels && <LabelList dataKey={s.key} position="top" formatter={comboBarLabel} fontSize={barLabelSize} fontWeight={barLabelWeight} fill={barLabelColor ?? colors.ink} />}</Bar>)}
          {lines.map((s, i) => <Line key={s.key} yAxisId="right" type="monotone" dataKey={s.key} name={s.label} stroke={s.color ?? (lineMarkers ? colors.brand : seriesColor(s, i + 1))} strokeWidth={lineWidth} dot={lineMarkers ? { r: markerRadius, fill: '#fff', stroke: s.color ?? colors.brand, strokeWidth: 2 } : false} isAnimationActive={false} />)}
        </ComposedChart>
      </ResponsiveContainer>
    </Frame>
  );
}

export interface AreaChartProps extends Omit<XYChartProps, 'series'>, AxisLook {
  /** Line weight in px (default 2). */
  lineWidth?: number;
  /** Primary series drawn as a smooth area + line. */
  series: Series;
  /** Optional secondary line series on the same axis. */
  secondary?: Series;
  /** Y axis title, e.g. `Công suất (MWp)`. */
  yAxisTitle?: string;
  /** Dotted markers on every point. */
  markers?: boolean;
  /** Extra tooltip rows, e.g. PR from another field: `[{ key: 'pr', label: 'PR', unit: '%' }]`. */
  tooltipExtra?: Array<{ key: string; label: string; unit?: string; /** Row dot colour in the rich tooltip (default muted). */ color?: string }>;
  /** Unit appended to the primary value in the tooltip. */
  valueUnit?: string;
  /** Bottom legend with the series label (e.g. `Công suất (MWp)`). */
  legend?: boolean;
  /** Fixed y tick step (e.g. 10 → 0,10,20…); the domain is rounded up to a multiple. */
  yTickStep?: number;
  /** Place the tooltip above the hovered point instead of following the cursor. */
  tooltipAbove?: boolean;
  /** Fixed y axis top (e.g. 80 for data max ≈61); with `yTickStep` every step tick up to it renders. */
  yMax?: number;
  /** Rich tooltip rows: series colour dot, label and bold value. Default: plain text rows. */
  tooltipRich?: boolean;
  /** `right`: tooltip sits right of the hovered point (top ≈ point − 40 px), clamped inside the plot. */
  tooltipPlacement?: 'right';
  /** Y axis title font size in px (default 12); the axis widens so the title is not clipped. */
  yAxisTitleSize?: number;
  /** Area fill gradient colours, top (peak) → baseline, opaque (default: series colour at 35 % → 3 % opacity). */
  areaFill?: [string, string];
  /** Hover crosshair: `dashed` dark line (default: recharts' plain grey cursor). */
  crosshair?: 'dashed';
  /** Vertical grid lines as well (default: horizontal only). */
  gridVertical?: boolean;
  /** Dot radius for `markers` (default 3; stroke 2 when set). */
  markerRadius?: number;
  /** Bold values in every tooltip row (with `tooltipFormatter`). */
  tooltipBold?: boolean;
}

/** Ticks 0..max at `step`, exported for tests. */
export function yTicks(max: number, step: number, maxTicks = 50): number[] {
  if (!Number.isFinite(max) || !Number.isFinite(step) || step <= 0) return [0];
  let s = step;
  let n = Math.ceil(Math.max(max, 0) / s);
  if (n > maxTicks) { s = Math.ceil(Math.max(max, 0) / maxTicks / step) * step; n = Math.ceil(Math.max(max, 0) / s); }
  return Array.from({ length: n + 1 }, (_, i) => i * s);
}

/** Tooltip rows `Công suất: 61,2 MWp` / `PR: 78,4 %`, exported for tests. */
export function areaTooltipRows(row: Record<string, string | number | null>, series: Series, valueUnit?: string, extra: AreaChartProps['tooltipExtra'] = [], secondary?: Series) {
  const fmtRow = (label: string, v: unknown, unit?: string) => `${label}: ${chartFormat.value(v, 1)}${unit ? ` ${unit}` : ''}`;
  return [
    fmtRow(series.label, row[series.key], valueUnit),
    ...(secondary ? [fmtRow(secondary.label, row[secondary.key], valueUnit)] : []),
    ...extra.map((e) => fmtRow(e.label, row[e.key], e.unit)),
  ];
}

/** Right placement: x = point + 12 (flips left of the point when it would pass the plot's right edge), y = point − 40 clamped to the plot. Exported for tests. */
export function tooltipRightPosition({ pointX, pointY, width, height, plot, gap = 12, lift = 40 }: { pointX: number; pointY: number; width: number; height: number; plot: { left: number; top: number; width: number; height: number }; gap?: number; lift?: number }) {
  const right = plot.left + plot.width;
  const bottom = plot.top + plot.height;
  let x = pointX + gap;
  if (x + width > right) x = Math.max(plot.left, pointX - gap - width);
  const y = Math.max(plot.top, Math.min(pointY - lift, bottom - height));
  return { x, y };
}

/** Rich tooltip rows `{label, value, color}`, exported for tests. */
export function areaTooltipItems(row: Record<string, string | number | null>, series: Series, valueUnit?: string, extra: AreaChartProps['tooltipExtra'] = [], secondary?: Series) {
  const val = (v: unknown, unit?: string) => `${chartFormat.value(v, 1)}${unit ? ` ${unit}` : ''}`;
  return [
    { label: series.label, value: val(row[series.key], valueUnit), color: series.color ?? colors.brand },
    ...(secondary ? [{ label: secondary.label, value: val(row[secondary.key], valueUnit), color: secondary.color ?? colors.severity.low }] : []),
    ...extra.map((e) => ({ label: e.label, value: val(row[e.key], e.unit), color: e.color ?? colors.muted })),
  ];
}

/** Tooltip rows through a caller formatter: series, secondary and every `tooltipExtra` row, `{label, text, color}`. Exported for tests. */
export function areaTooltipFormatted(row: Record<string, string | number | null>, series: Series, extra: AreaChartProps['tooltipExtra'] = [], secondary: Series | undefined, format: (value: unknown, name: string) => string) {
  return areaTooltipItems(row, series, undefined, extra, secondary).map((t, i) => {
    const src = i === 0 ? series : secondary && i === 1 ? secondary : extra[i - (secondary ? 2 : 1)];
    return { label: t.label, color: t.color, text: format(row[src.key], t.label) };
  });
}

interface AreaTipProps { active?: boolean; payload?: Array<{ payload: Record<string, string | number | null> }>; label?: unknown; coordinate?: { x?: number; y?: number }; viewBox?: { x?: number; y?: number; width?: number; height?: number } }
/** Smooth green area + line with hover tooltip (site monitoring). */
export function AreaChart({ data, xKey, series, secondary, xType = 'category', shortDate, title, unit, yAxisTitle, markers, tooltipExtra, valueUnit, legend, yTickStep, tooltipAbove, yMax, tooltipRich, tooltipPlacement, yAxisTitleSize, areaFill, crosshair, gridVertical, tooltipBold, markerRadius, simulated, height, ariaLabel, tooltipFormatter, lineWidth = 2, ...look }: AreaChartProps) {
  const ax = axisProps(look);
  const maxV = Math.max(0, ...data.flatMap((d) => [series.key, ...(secondary ? [secondary.key] : [])].map((k) => Number(d[k]) || 0)));
  const stepOk = yTickStep !== undefined && Number.isFinite(yTickStep) && yTickStep > 0;
  const yMaxOk = yMax !== undefined && Number.isFinite(yMax) && yMax > 0;
  // yMax is headroom: the domain top is never below the (step-rounded) data max.
  const topNeeded = yMaxOk ? Math.max(yMax!, maxV) : maxV;
  const ticks = stepOk ? yTicks(yMaxOk ? Math.max(topNeeded, 0) : maxV, yTickStep!) : undefined;
  const domainMax = ticks ? ticks[ticks.length - 1] : yMaxOk ? topNeeded : undefined;
  const titleSize = yAxisTitleSize && yAxisTitleSize > 0 ? yAxisTitleSize : look.axisTitleSize && look.axisTitleSize > 0 ? look.axisTitleSize : 12;
  const color = series.color ?? colors.brand;
  const gid = `area-${useId().replace(/:/g, '')}`;
  const Tip = ({ active, payload, label, coordinate, viewBox }: AreaTipProps) => {
    if (!active || !payload?.length) return null;
    const rightWins = tooltipPlacement === 'right';
    const above = tooltipAbove && !rightWins;
    const right = rightWins && coordinate?.x !== undefined && coordinate?.y !== undefined && !!viewBox;
    const place = (el: HTMLDivElement | null) => {
      if (!el || !right || !viewBox) return;
      const pos = tooltipRightPosition({ pointX: coordinate!.x!, pointY: coordinate!.y!, width: el.offsetWidth, height: el.offsetHeight, plot: { left: viewBox.x ?? 0, top: viewBox.y ?? 0, width: viewBox.width ?? 0, height: viewBox.height ?? 0 } });
      el.style.left = `${pos.x}px`; el.style.top = `${pos.y}px`;
    };
    return (
      <div ref={place} data-testid="area-tooltip" data-above={above ? 'true' : undefined} data-placement={right ? 'right' : undefined}
        style={right ? { position: 'absolute', left: 0, top: 0, whiteSpace: 'nowrap' } : undefined}
        className={`rounded-md border border-line bg-white px-3 py-2 text-sm shadow-md${above ? ' -translate-y-full -mt-3' : ''}`}>
        <div className="mb-1 font-semibold text-ink">{chartFormat.x(label, xType)}</div>
        {tooltipFormatter
          ? areaTooltipFormatted(payload[0].payload, series, tooltipExtra, secondary, tooltipFormatter).map((t) => (tooltipRich
            ? (
              <div key={t.label} data-testid="area-tooltip-row" className="flex items-center gap-2">
                <span data-testid="area-tooltip-dot" aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: t.color }} />
                <span className={tooltipBold ? 'font-semibold text-ink' : undefined}>{t.text}</span>
              </div>)
            : <div key={t.label}>{t.text}</div>))
          : tooltipRich
            ? areaTooltipItems(payload[0].payload, series, valueUnit, tooltipExtra, secondary).map((t) => (
              <div key={t.label} data-testid="area-tooltip-row" className="flex items-center gap-2">
                <span data-testid="area-tooltip-dot" aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: t.color }} />
                <span>{t.label}</span><b className="ml-auto pl-3 font-semibold text-ink">{t.value}</b>
              </div>))
            : areaTooltipRows(payload[0].payload, series, valueUnit, tooltipExtra, secondary).map((t) => <div key={t}>{t}</div>)}
      </div>
    );
  };
  return (
    <Frame title={title} unit={unit} simulated={simulated} height={height} label={ariaLabel ?? title}
      table={xyTable(data, xKey, xType, [{ ...series, unit: valueUnit }, ...(secondary ? [{ ...secondary, unit: valueUnit }] : []), ...(tooltipExtra ?? []).map((e) => ({ key: e.key, label: e.label, unit: e.unit }))])}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">{areaFill
              ? <><stop offset="0%" stopColor={areaFill[0]} /><stop offset="100%" stopColor={areaFill[1]} /></>
              : <><stop offset="0%" stopColor={color} stopOpacity={0.35} /><stop offset="100%" stopColor={color} stopOpacity={0.03} /></>}</linearGradient>
          </defs>
          <CartesianGrid {...gridProps(look)} vertical={!!gridVertical} />
          <XAxis dataKey={xKey} tickFormatter={(v) => chartFormat.x(v, xType, shortDate)} {...ax} />
          <YAxis ticks={ticks} interval={yMaxOk && ticks ? 0 : undefined} domain={domainMax !== undefined ? [0, domainMax] : undefined} label={yAxisTitle ? { value: yAxisTitle, angle: -90, position: 'insideLeft', fontSize: titleSize, fill: look.axisTitleColor ?? colors.muted, ...(yAxisTitleSize || look.axisTitleSize ? { style: { textAnchor: 'middle' } } : {}) } : undefined} tickFormatter={(v) => chartFormat.value(v, 1)} {...ax} width={56 + Math.max(0, titleSize - 12) * 2} />
          <Tooltip content={<Tip />} {...(crosshair === 'dashed' ? { cursor: { stroke: '#4b5563', strokeDasharray: '4 4' } } : {})} {...(tooltipPlacement === 'right' ? { position: { x: 0, y: 0 }, allowEscapeViewBox: { x: true, y: true } } : {})} />
          {legend && <Legend wrapperStyle={{ fontSize: 14 }} />}
          <Area type="monotone" dataKey={series.key} name={series.label} stroke={color} strokeWidth={lineWidth} fill={`url(#${gid})`} fillOpacity={areaFill ? 1 : undefined} dot={markers ? { r: markerRadius ?? 3, fill: '#fff', stroke: color, strokeWidth: markerRadius ? 2 : 1.5 } : false} activeDot={{ r: 5 }} isAnimationActive={false} />
          {secondary && <Line type="monotone" dataKey={secondary.key} name={secondary.label} stroke={secondary.color ?? colors.severity.low} strokeWidth={lineWidth} dot={false} isAnimationActive={false} />}
        </ComposedChart>
      </ResponsiveContainer>
    </Frame>
  );
}
