/**
 * Page-level skin for the design-06 inverter table (core DataTable `density="compact"` underneath).
 * Measured from docs/design/06-site-monitoring.png (1448 px): header is a filled slate band (≈32 px, bold ink 13 px, no outer
 * border), body cells 14 px with numeric columns 15 px and centred, status chips 13.5 px (taller than core `md`).
 */
export const DESIGN_TABLE = [
  '[&>div]:!border-0 [&>div]:!shadow-none [&>div]:!rounded-none',
  '[&_thead]:bg-[#eff0f1] [&_th]:text-[13px] [&_th]:font-bold [&_th]:text-ink [&_th]:py-2',
  '[&_th:first-child]:rounded-l-lg [&_th:last-child]:rounded-r-lg',
  '[&_td]:text-[14px] [&_td.num]:text-[15px]',
].join(' ');
/** Column className for centred numeric columns (applied to th and td). */
export const NUM_COL = 'num !text-center';
/** Status chip override: design chips are 13.5 px / 26 px tall (core `md` is 12 px / 20 px). */
export const STATUS_CHIP = '!text-[#0b5a27] px-3 py-1 text-[13.5px] [&>span>svg]:!h-4 [&>span>svg]:!w-4';
/** Per-tone chip colours measured from design 06 (CIEDE2000 ≤ 3 vs the 1x raster; core Badge tones are ΔE 3–5 off). */
export const STATUS_CHIP_TONE: Record<string, string> = { success: '!bg-[#e9fae9] !text-[#095a0d]', warning: '!bg-[#fef3e0] !text-[#e86003]' };
/** Recharts axis text of design 06: ink colour, 13 px ticks (core hard-codes 12 px muted); axis title stays 12 px, larger clips in core label placement. */
export const DESIGN_CHART = '[&_.recharts-cartesian-axis-tick_text]:!fill-ink [&_.recharts-cartesian-axis-tick_text]:!text-[13px] [&_.recharts-label]:!fill-ink [&_[data-testid=area-tooltip]]:!text-[12.5px] [&_[data-testid=area-tooltip]]:!px-2.5 [&_[data-testid=area-tooltip]]:!py-1.5';

/** Tighter card chrome (design 06: ≈16 px vertical padding, short header rule). */
export const CARD_TIGHT = '!py-4 [&>div:first-child]:!mb-3 [&>div:first-child]:!pb-2.5';
/** Timeline skin of design 06: dark 13 px date/time column, 14 px titles, 12.5 px bodies, tighter rows. */
export const DESIGN_TIMELINE = [
  '[&_li>div:first-child]:!text-[13px] [&_li>div:first-child]:!text-ink [&_li>div:first-child>div]:!font-normal',
  '[&_li>div:nth-child(2)]:order-first [&_li>div:first-child]:!text-left [&_[data-ring]]:!border-brand-600 [&_[data-ring]]:!bg-brand-600 [&_li>div:last-child>div]:!text-ink',
  '[&_li:has([data-boxed=false])>div:last-child]:!border-transparent [&_li:has([data-boxed=false])>div:last-child]:!bg-transparent',
  '[&_li>div:last-child]:!mb-1.5 [&_li>div:last-child]:!py-1.5 [&_li>div:last-child]:!text-[12.5px] [&_li>div:last-child>p]:!text-[14px]',
].join(' ');
