# UI core (`apps/web/src/core`)

Import everything from `@/core`. Core never imports from `app/` or features and never fetches data. Features compose these; they do not add their own styling for the pieces below.

## Tokens
Defined in `core/tokens.css` (Tailwind v4 `@theme`, imported by `app/globals.css`); TS mirror in `core/tokens.ts` (`colors`) for charts.
- Brand: `brand-50…900` (primary `brand-600` #16a34a; sidebar is navy `--color-sidebar` #112238, see #148 below).
- Severity: `sev-high` (Cao, red), `sev-medium` (Trung bình, orange), `sev-low` (Thấp, blue), each with `-bg`.
- Surfaces/text: `surface`, `page`, `line`, `ink`, `muted`. Radii `rounded-control`/`rounded-card`; shadows `shadow-card`/`shadow-pop`; font `font-sans` (Inter).

## Layout
- `AppShell` — navy sidebar + top bar. Props: `nav`, `organizationName/Code`, `userName`, `onLogout`. `components/Shell.tsx` wires it to auth and the sidebar entries.
- `PageHeader({title, description?, actions?})`, `Card({title?, icon?, badge?, actions?, tone?:'default'|'highlight'})` (`highlight` = green AI-suggestion tint), `Text({variant:'headline'|'body'|'label'|'muted', lead?})` for card body typography.

## Primitives
`Button` (primary/secondary/danger/ghost, sm/md, `loading`), `LinkButton({href, variant?, size?})` (button-styled Next `Link` for navigation), `Input`, `Textarea`, `Select` (`options`, `placeholder`; `placeholder={false}` renders no empty option for required selects that always hold a value; an empty/unmatched controlled value shows a hidden disabled "Chọn..." so nothing is silently selected), `Checkbox`, `DatePicker` (masked dd/MM/yyyy text input, ISO value in/out, native picker button; helpers `formatDateVi`/`parseDateVi`), `Badge` (never wraps; pass `whitespace-normal` for long text), `StatusBadge({kind:'severity'|'ticket'|'site', value})`, `Tabs` (controlled, arrow-key navigation).
- Text fields take `id` + `label` (always labelled), optional `error` (`aria-invalid`, `role=alert`) and `hint`.
- Status maps live in `core/status.ts` (`ticketStatus`, `siteStatus`, `severityStatus`); unknown values fall back to a neutral badge with the raw value.
- Focus rings on every interactive element; all built-in copy is Vietnamese.

## Format helpers (`core/format.ts`)
`formatNumber(n, digits=0)` → `1.000,00`; `formatMWp(86.24)` → `86,24 MWp`; `formatKWh(1250.5)` → `1.250,5 kWh`; `formatPercent(87.5)` → `87,5%`; `formatDate('2026-03-09' | Date)` → `09/03/2026` (ISO text is not timezone-shifted). Null/NaN/invalid → `–`.

## Data display
- `StatCard({label, value, delta? (percent), deltaAbs? (absolute, "+N" + deltaLabel; shown when no percent delta), deltaLabel?, icon?, simulated?, loading?})` — KPI card; pass a pre-formatted `value`.
- `DataTable({caption, columns, rows, rowKey, loading?, error?, errorTraceId?, onRetry?, filters?, rowActions?, onRowClick?, pageSize?, defaultSort?, defaultPage?})` with `Column {key, header, cell?, sortable?, sortValue?, align?}`. Client mode sorts (Vietnamese collation, stable, asc→desc→none) and paginates. Server mode: pass `total`, `page`, `onPageChange` (and `sort`/`onSortChange`); rows are shown as given. Has loading skeleton rows, `EmptyState`, `ErrorState` (retry). Optional `errorTraceId?: string` (pass `traceIdOf(query.error)` from `@/lib/api/errors`) renders the copyable "Mã theo dõi" line under the error (#230).
```tsx
<DataTable caption="Khách hàng" columns={cols} rows={q.data?.items ?? []} rowKey={(r) => r.id}
  loading={q.isPending} error={q.isError && q.error.message} onRetry={q.refetch}
  filters={<FilterBar onReset={reset}><Input id="q" label="Tìm kiếm" /></FilterBar>}
  rowActions={(r) => <Can permission={PermissionCode.CUSTOMERS_WRITE}><Button size="sm">Sửa</Button></Can>} />
```
### DataTable / FilterBar parity (#58)
All new props are opt-in; defaults keep existing callers working. Restyled by default: sentence-case semibold headers (was uppercase), numbered pagination footer (replaces "Trước/Sau"), FilterBar reset label "Đặt lại bộ lọc" (was "Xóa bộ lọc") as a green link-button.
- `density: 'comfortable' | 'compact'` (#128). `compact` = the design table scale of docs/design 04/02/06/07: 13px body, 12px headers, `px-1.5 py-[9px]` cells (≈44.5px single-line rows, #134), `gap-0.5` between row actions; cells wrap unless the column sets `whitespace-nowrap`. Default unchanged. Pair with `<Badge size="sm">` / `<StatusBadge size="sm">` (11px, `px-2`) for chips inside the table. Measured: /customers at 1448×1000 (7 columns + selection + actions, 310px side panel) fits with scrollWidth 822 = clientWidth 822 when the "Số công trình" header is allowed to wrap (`className: 'w-16'`); at the default density the same table needs 940px. Proof: `docs/design/proof/core-128-customers-compact.png`. Use it for dense lists with many columns beside a panel.
- Sort: `Column.sortable` shows ⇅ / ↑ / ↓; controlled with `sort` + `onSortChange` (server sort: rows shown as given).
- Selection: `selectable`, `selectedKeys?` (controlled) / `onSelectionChange(keys)`. Select-all toggles the rows shown (indeterminate when partial); selected row = light-green fill + green outline (`aria-selected`).
- `chevron` adds a trailing › column; `rowActions` + `rowActionsHeader` (default "Thao tác").
- Footer (hidden when total is 0): `noun` ("Hiển thị 1 – 10 trên 126 khách hàng", default "dòng"), numbered pages with ellipsis, ‹ ›, active page green. Shown when `total > pageSize` or `pageSizeOptions` is set. `pageSizeOptions` renders the "N / trang" select; controlled with `pageSize` + `onPageSizeChange(size)`, otherwise the table keeps the choice. Size is controlled only when both `pageSize` and `onPageSizeChange` are given (callback alone: local choice, callback still fires). Any size change — select or external `pageSize` prop — returns to page 1. `pageSizePosition: 'before' | 'after'` (default `before`, as design 04) places the select relative to the page buttons.
- `FilterBar({children, rows?, onReset?, resetLabel?})`: `children` = first row, `rows` = further rows; the reset link sits at the end of the last row. `FilterField({label, htmlFor?})` labels a custom control (core inputs are already labelled).
- `@dt/shared` pagination contract: `PAGE_SIZE_OPTIONS` [10,20,50], `TABLE_PAGE_SIZES` (`customers` 10/20/50, `alerts` 8/20/50), `normalizePageSize`, `pageRange(page,pageSize,total)` → `{from,to}`, `pageWindow(page,pages)` → `(number|'ellipsis')[]`.
- `formatRange?(from, to, total) => ReactNode` (#117) replaces the whole footer range text, e.g. ``formatRange={(a, b, n) => `Hiển thị ${a}–${b} trong ${formatNumber(n)} khách hàng`}``. Absent → default "Hiển thị a – b trên N <noun>" (`noun` is ignored when overridden).
```tsx
<DataTable ... noun="cảnh báo" density="compact" selectable chevron
  pageSize={TABLE_PAGE_SIZES.alerts.default} pageSizeOptions={TABLE_PAGE_SIZES.alerts.options}
  sort={sort} onSortChange={setSort} onPageSizeChange={setSize} />
```
- `SidePanel({title, subtitle?, chips?, actions?, footer?, onClose?, dividerInset?})` + `DetailRow({label})` — non-modal detail panel beside a list; `chips` sit under the title, `footer` is sticky outside the scrolling body. `dividerInset` (px, opt-in) replaces the full-width header/footer borders with 1px `bg-line/60` rules (the DetailRow row-divider tone) inset that many px from both panel edges (capped at 50% of the panel width per side; non-finite or ≤0 values fall back to the default) (design 04 detail panel: `dividerInset={16}`, i.e. aligned with the body padding); omitted/0 keeps the default full-width borders.
- `Kanban<T>({columns, cardKey, renderCard, cardLabel, renderActions?, selectedId?, onSelect?, onLoadMore?, emptyText?, listMaxHeight? ('36rem' ≈ 3 ticket cards), className?})` — generic board, no drag-and-drop, knows nothing about tickets. `KanbanColumn {id, title, icon?, tone? ('neutral'|'info'|'warning'|'success'), count (server total, not loaded length), items, hasMore?, loading?, loadingMore?}`. Each column scrolls on its own. Each card is `<li>` with one native activation `<button aria-label={cardLabel(item)}>` wrapping `renderCard(item, {current, columnId})` (keep that content non-interactive); interactive extras (menus) go in `renderActions(item, columnId)`, rendered as a sibling bottom-right, so their clicks/keys never select the card. `selectedId` card gets `aria-current="true"`, green outline + tint. `onLoadMore(columnId)` fires from the "Tải thêm" button (whenever `hasMore`, also for an empty column) and when a column is scrolled within 48px of its end; it fires once per page: return the fetch promise from `onLoadMore` and the guard releases when it settles (resolve or reject, so a failed request can be retried); for a void return it releases when `items.length` changes or `loadingMore` drops. Guards of removed columns are cleared. Set `hasMore=false` when a column is exhausted.

## Overlays

`Modal` and `Drawer` (`{open, onClose, title, footer?}`): portal, `role=dialog aria-modal aria-labelledby`, initial focus, Tab trap, Escape / backdrop click closes, focus restored, body scroll locked via a shared ref-counted lock (`lockScroll`); the trap only considers visible, enabled, tabbable elements (`tabbables`) and pulls stray focus back in. Key policy is the pure `dialogKey` (tested).

## Forms
`FormField({label, required?, error?, hint?})` generates the id and passes `{id, aria-invalid, aria-describedby, aria-required}` to a render-prop control; the message is `role=alert` on error. Primitives (`Input` …) already do this themselves.

## Feedback
`EmptyState`, `ErrorState({title?, message?, onRetry?, traceId?})` ("Thử lại"; with `traceId` it shows "Mã theo dõi: <id>" and a "Sao chép" button), `LoadingSkeleton({lines?, variant?})`. Toasts: wrap the tree in `ToastProvider` (not yet mounted globally; mount it where needed or in `Providers`), then `const { toast } = useToast(); toast({title, description?, tone:'success'|'error'|'info', durationMs?})`. Live region, auto-dismiss 5 s.

## Charts (Recharts, data via props only)
`LineChart` / `BarChart({data, xKey, series:[{key,label,color?}], xType:'date'|'category', shortDate? (dd/MM ticks), title (**required** on every chart; contract change from #27), simulated?, height?})`, `ComboChart({data, xKey, bars, lines, barUnit?, lineUnit?, title, …})` (axes labelled with their units; tooltip appends each series' unit) (bars on the left Y axis, lines on the right), `DonutChart({title, data:[{name,value,color?}], …})`. Ticks/tooltips use vi-VN numbers and dd/MM/yyyy dates (`chartFormat`). `simulated` shows a "mô phỏng" badge.

## Permission-aware rendering
`usePermission(code | code[]` (base `PermissionCode` or a value returned by `definePermissions`, e.g. `CustomerPermission.WRITE`; `definePermissions` keeps literal + branded types, so plain strings/typos fail typecheck), 'all'|'any')` and `<Can permission fallback?>` read `useAuth().user.permissions`. Convenience only — the API enforces.

## Data pattern (`src/lib/api`)
All requests go through `api<T>()` (in-memory access token, single-flight refresh, `HttpError`). One TanStack Query hook per resource in `hooks.ts` (`['resource', filters]` keys, `keepPreviousData` for lists, mutations invalidate affected keys). Pages never call `fetch`; core components receive `data/loading/error/onRetry` as props.

## Catalog
`/dev/catalog` renders every component and state with static data (no API calls). Available in `next dev`, or in production only for users with `users:write`; not in the sidebar. Screenshot: `docs/design/proof/core-c4-catalog.png`.

## Tests
`npm test -w @dt/web` — `src/core/core.test.tsx` renders primitives with `react-dom/server` (no extra deps); `core/composites.test.tsx` covers the composites (keyboard policy as a pure function); `core/dom.test.tsx` uses jsdom + Testing Library (`// @vitest-environment jsdom` per file) for Modal/Drawer focus, trap, scroll lock and DataTable page reconciliation.

## Visual foundations (#59)
- Tokens (`core/tokens.css`): `--text-page-title` 33px/800 (#148; was 32px/700), `--text-card-title` 18px, `--text-kpi` 28px, card radius 14px (`Card`, `DataTable`; #148), softer card shadow; controls are 40px high (`Input`).
- `Input({leadingIcon?})` — icon inside the field, left.
- `Card({tone: 'default'|'green'|'blue'|'highlight', icon?, title, badge?, actions?})` — `green` (= `highlight`) AI tint, `blue` info tint; the icon takes the tone colour; 18px bold title, 20px padding.
- `Badge({tone, icon?})`; `StatusBadge({kind, value, icon?=true})` with kinds `severity` (Cao ⚠ red / Trung bình ⓘ orange / Thấp ⓘ blue), `priority`, `ticket`, `site`, `customerStatus` (Đang hoạt động / Tạm ngừng), `customerType` (Doanh nghiệp building / Hộ sản xuất house). Icon keys live in `status.ts` (`StatusMeta.icon`).
- `StatCard({label, value, tone?: 'green'|'blue'|'teal'|'red'|'orange', icon?, valueDanger?, delta? (percent), deltaAbs?, deltaLabel?, invertDelta?})` — icon tile, 28px bold value; delta renders `+3 (+14,3%)` / `−2 (−33,3%)` (explicit `+`, Unicode minus, vi-VN) with ▲/▼; green when up, red when down, swapped by `invertDelta` (e.g. "Quá hạn"). `formatSigned(n, digits?)` is exported.
- `Timeline({items: {date, time?, tone?, title, body?}[]})` — date/time left, tone dot on a rail, tinted card.
- `Stepper({steps: {label, state: 'done'|'current'|'todo', at?}[]})` — done ✓ green, current ringed, todo grey; `at` or "—" under each label.

## Dates and the org clock (`core/date.ts`, `useOrgNow`)

Screens never call `new Date()` for business time. `useOrgNow()` (`lib/api/hooks.ts`) returns `{ now: Date | null, ready }` (null until loaded; there is no device-clock fallback, so gate on `ready`) from `GET /auth/me` `orgNow` (the org's demo clock or real time). Pure helpers in `core/date.ts` take that `now`; calendar days are Vietnam days (UTC+7) as `yyyy-MM-dd`:

- `vnDateOf(instant)`, `vnDayStart(date)` (UTC instant of VN midnight), `addVnDays`, `isVnDate`, `formatVnDate`, `formatVnInstant` (dd/MM/yyyy).
- `toApiRange({from, to})`: UI range with INCLUSIVE end day → `{from, to}` ISO instants, `from` inclusive, `to` EXCLUSIVE (next VN midnight). A same-day range is exactly that day.
- `resolvePreset('7d'|'30d'|'90d', now)` → the N VN days ending today; `presetLabel` → `7 ngày qua (14/01/2025 – 20/01/2025)`; `formatRange`; `RANGE_PRESETS`.

### Popover, Menu, SplitButton (`core/overlay`)
- `Popover({trigger, children, open?/defaultOpen?/onOpenChange?, align?: 'start'|'end', role?, label?, initialFocus?: 'first'|'panel'|'none', panelClassName?})` — anchored non-modal panel rendered in a **portal on `document.body`** with `position: fixed`; it flips above the anchor when there is more room there, shifts to stay inside the viewport, and repositions on scroll/resize (`computePlacement` is the pure, exported rule). `trigger` is a render prop: spread its props (`ref`, `id`, `onClick`, `aria-*`) on a `<button>`. `children` may be `(close) => node`. Focus moves to the first tabbable (or the panel) on open (`initialFocus` overrides); `role="dialog"` is named by `label`, else by its trigger. Escape / outside press close it and focus returns to the trigger. Key events inside the panel do not reach an enclosing Modal/Drawer focus trap, so a popover or menu opened from a drawer footer stays operable.
- `Menu({items: {label, onSelect, icon?, danger?, disabled?}[], label?, align?, trigger?})` — WAI-ARIA menu button; default trigger is a kebab (⋮). Opens focused on the first enabled item; ArrowUp/Down (wrap), Home/End, typeahead, Enter/Space select, Escape/Tab close. Use `trigger` for a dropdown with a custom button (bell, tenant switcher).
- `SplitButton({label, onClick, items, disabled?, menuLabel?})` — primary action plus chevron opening a Menu.
- `Modal`/`Drawer` accept `headerActions` and `chips` (beside close / under title); `footer` was already sticky outside the scroll body.
### Chart parity (#61) — all new props optional; existing callers unchanged
- `ComboChart` adds `barAxisTitle?`, `lineAxisTitle?` (rotated axis titles, default to the unit), `barDomain?`/`lineDomain?` (`[0,70]`, `[70,100]`), `barTickCount?`/`lineTickCount?`, `barLabels?` (vi-VN value above each bar, `52,1`; `comboBarLabel`), `lineMarkers?` (white-filled dots; line defaults to brand green), `header?` (right-aligned slot in the title row, e.g. "Tổng sản lượng: 405,8 MWh"). Legend stays at the bottom; with `lineUnit="%"` right ticks get a `%` suffix.
- `DonutChart` adds `center?: {value, caption?}` (e.g. `158` / `công trình`), `segmentLabels?` (white `82,3%` on segments ≥ 4 %), `legend?: 'bottom' | 'right'` (`right` = coloured square, name and `130 (82,3%)`), `ring?: 'default' | 'wide'` (`default` keeps the original 55 %/80 % radii with 2° gaps; `wide` = 52 %/98 %, no gap, as in design 07), `percents?: number[]` (authored percentages shown as given in labels, legend and text alternative, e.g. `[82.3, 12.7, 5]`). Helpers: `donutPercent(values, i, percents?)` → `82,3%`, `donutLegendText(values, i, percents?)` → `130 (82,3%)`. Shares use largest-remainder rounding to 1 decimal so they always sum to exactly 100,0 % (130/20/8 → 82,3 / 12,6 / 5,1).
- `AreaChart({data, xKey, series: Series, secondary?, yAxisTitle?, markers?, valueUnit?, tooltipExtra?: [{key,label,unit?}], …})`: smooth green area + line, optional dotted markers, hover tooltip (`Công suất: 61,2 MWp`, extra rows such as `PR: 78,4 %`; `areaTooltipRows` is the pure builder), single Y axis with title, optional secondary line, `legend?` (bottom legend with the series label, e.g. `Công suất (MWp)`), per-instance gradient id (`useId`).
- `AreaChart` opt-ins (#143, defaults unchanged): `yMax` is **headroom, a minimum axis top**: the domain top is `max(yMax, data max)` rounded up to the next `yTickStep` multiple when a step is set (so `yMax=75, step=10` → 80, and data 95 with `yMax=80` → 100, never clipped); step ticks run 0..domain top. Ignored when ≤0 or not finite. Only when a valid `yMax` is given does the Y axis get `interval={0}` (every step tick renders); `yTickStep` alone behaves exactly as before. `tooltipRich` (rows with series colour dot, label, bold value; `areaTooltipItems` is the pure builder). `yAxisTitleSize` (title px; axis widens 2 px per px above 12 so it is not clipped). `tooltipPlacement="right"`: the tooltip box is positioned by `tooltipRightPosition` (exported, pure): x = point + 12, flipping left of the point only if it would pass the plot's right edge; y = point − 40 clamped to `[plotTop, plotBottom − height]`, so it never rises above the plot. When both `tooltipPlacement="right"` and `tooltipAbove` are set, right placement wins and `tooltipAbove` is ignored.
- Accessibility: every chart (`LineChart`, `BarChart`, `ComboChart`, `DonutChart`, `AreaChart`) renders a visually hidden table (`xyTable`, `ChartTable`) linked to the `<figure>` by `aria-describedby`, listing every value with its unit (area tooltip extras such as PR included; donut lists count and share). Donut legend items carry `aria-label="Sự cố: 8 (5,1%)"`.
- Proof: `docs/design/proof/core-61-charts.png`, `core-61-area-tooltip.png`.
## LocationMap (`core/map`, Leaflet + OpenStreetMap)
`LocationMap({center?, zoom?=13, marker?:{lat,lng,label?}, draggable?, onChange?, address?, addressAction?, height?=204})` — location card map (design 01): green pin with a label bubble under it, custom zoom +/−, fullscreen toggle (Escape exits; modal: locks body scroll, traps focus, restores both on exit/unmount), and an address line with a right-hand slot (e.g. a "Chỉnh sửa" link). Client-only: `LocationMap` is a `next/dynamic({ssr:false})` wrapper over `LocationMapView`, so Leaflet never runs on the server; import it from `@/core` in any page.
- Controlled: `marker` is the source of truth; a changed `marker` moves the pin (and pans if it left the view). Editing needs BOTH `draggable` and `onChange`: then a map click or pin drag calls `onChange({lat,lng})`. After a drag the pin snaps back to `marker` unless the caller changes `marker`. Otherwise the pin is fixed. `center` only sets the initial view (default: the marker, then Hồ Chí Minh).
- Tiles are free OSM (`tile.openstreetmap.org`) with the required "© OpenStreetMap contributors" attribution; no API keys. No geocoding: `address` is caller-supplied text. The pin is an inline SVG `divIcon`, so no marker images are hot-linked; Leaflet CSS is bundled.
- Labels are rendered as text (`textContent`), never HTML.
- **Accessibility:** pointer placement has no keyboard alternative, so every editable consumer must also provide lat/lng inputs (P01 #80 adds them).
- Tests must not hit the network: spy `L.tileLayer` to return `L.layerGroup()` (see `map/map.test.tsx`).
```tsx
<LocationMap marker={{ lat, lng, label: name }} draggable onChange={(p) => setPos(p)}
  address={address} addressAction={<button onClick={edit}>Chỉnh sửa</button>} />
```

### Form composites (`core/ui`, #60)
- `DateRangePicker({value: {preset: '7d'|'30d'|'90d'|'custom', from, to}, onChange(value, api), now: Date | null, label?})` — face `📅 7 ngày qua (14/01/2025 – 20/01/2025) ⌄`; popover has presets plus a two-click custom range calendar (reversed clicks are swapped). `from`/`to` are INCLUSIVE `yyyy-MM-dd` VN days; `api` is `toApiRange(value)` (`to` exclusive). `now` is `useOrgNow().now`; while `null` presets are disabled (no device-clock fallback). Start from `presetValue('7d', now)`; `rangeValueLabel(value)` gives the face text.
- `DayNavigator({value, onChange, today?, min?, max?})` — `‹ 📅 Ngày 20/01/2025 ›`; arrows step calendar days (across month ends), the centre opens a calendar popover.
- `DatePickerCalendar({value?, range?, onSelect, focusDate?, today?, min?, max?})` — the shared month grid (Monday first, `role="grid"`, roving tabindex): ←/→ ±1 day, ↑/↓ ±7, Home/End week start/end, PageUp/PageDown ±1 month; click/Enter selects. `monthGrid`, `addVnMonths` exported.
- `Select` gained `leadingIcon` and `inlineLabel` (label rendered inside the control as `Trạng thái: Tất cả`, still the accessible name). Existing usage is unchanged.
- `Textarea` gained `limit` — shows `93/500`; soft limit (use `maxLength` to block typing): over it the counter turns red and the field is `aria-invalid`.
- `Checklist({title?, items: {id, label, checked, disabled?}[], onChange?(id, checked, nextItems), readOnly?})` — title shows progress `(3/5)`; `checklistProgress(items)` exported.
- `SegmentedControl({options: {value, label, icon?}[], value, onChange, label})` — `radiogroup` of `aria-checked` radios; arrows move+select with wrap, Home/End jump, roving tabindex.

### AppShell, sidebar, top bar and slots (`core/layout`, K2b)
- `AppShell({nav, onLogout, organizationName?, organizationCode?, userName?, brand?, taglineLines?, bell?, tenantExtra?})` — 258px sidebar (flat navy #112238 (nav scrolls on short viewports; the art/tagline hides below 800px height), `public/dt-logo.svg` (46×32, panel + stand) + 25px extrabold wordmark, 46px rows, 18px regular labels (active: medium), 26px icons, green-gradient active pill derived from the route, footer with the lower, unobscured part of the design photo (`public/sidebar-photo.png`, 258×148, cropped 1:1 from `docs/design/04-customers.png` y938–1086; the sky above it is a CSS gradient sampled from the designs, see `public/CREDITS.md`) and the italic tagline `taglineLines`) and a 86px white top bar. `NavItem.icon` accepts any lucide icon; `SolarPanelIcon` (exported) covers "Công trình". The config lives in `components/Shell.tsx`.
- **Search slot**: `useShellSearch({placeholder?, value?, onChange?, label?})` inside any page. Default placeholder `DEFAULT_SEARCH_PLACEHOLDER` ("Tìm kiếm khách hàng, công trình, thiết bị…"). Pass `value` + `onChange` to control the field (results are the page's/F3's business); the override is removed when the page unmounts. Without it the field is uncontrolled.
- **Bell slot**: `bell={{count?, panel?, label?}}` — red badge when `count > 0` (hidden at 0, "9+" above 9; #136: 20 px circle, 12 px bold white digit, centred on the bell icon's top-right corner (`-right-0.5 -top-0.5` on the 40 px button); measured at 6× zoom on designs 02/04/05, previously 18 px / 11 px; aria-label `Thông báo (N chưa đọc)` unchanged); `panel` (node or `(close) => node`) is the Popover dropdown content (the feed belongs to P0 #77). With no `panel` the bell is a plain button.
- **Tenant chip**: building icon + org code + chevron opens a Popover with the user name, org name, optional `tenantExtra` line (renders nothing by default; the R5 "mô phỏng" marker goes here) and "Đăng xuất". No user name or logout is visible in the bar itself.
- K2b review additions: `NavItem.match?: string[]` aliases (e.g. Giám sát matches `/sites/*`; sub-routes like `/projects/add` already match); `useShellSearch` registers per caller (`useId`): the latest registration is shown and an unmount removes only its own; search max width 672px (measured in design 07: x 291→962 at 1448); `AppShell({simulated?})` shows an org-level "Dữ liệu mô phỏng" line in the tenant dropdown (off by default, P0 wires it from the demo clock); `ToolsIcon` crossed tools; page token `--color-page` is `#f3f6f4`.
### Search results slot (`useShellSearch({results})`, #115)

Opt-in; without `results` the plain top-bar field renders exactly as before. The slot is per `AppShell` (provider-scoped, no DOM selectors) and implements the WAI-ARIA combobox pattern:

```tsx
useShellSearch({
  value: q, onChange: setQ,                       // control the field
  results: {
    options: hits.map((h) => ({ key: h.id, label: h.name })),   // key unique; used in option ids
    onSelect: (o) => router.push(`/customers/${o.key}`),
    renderOption: (o, { active }) => <b>{o.label}</b>,          // optional
    emptyText: 'Không có kết quả',                              // optional; nothing opens when empty and omitted
    listLabel: 'Kết quả tìm kiếm',                              // optional
  },
});
```

- Input: `role=combobox`, `aria-autocomplete=list`, `aria-expanded`, `aria-controls` (listbox id, only while the list is shown), `aria-activedescendant` (active option id). Options: `role=option`, `aria-selected`. Ids come from `useId`, so they are unique per AppShell.
- Keys: ArrowDown/ArrowUp move (wrapping) and open, Enter selects the active option, Escape closes; typing opens; blur outside closes. Focus stays on the input (options use `mousedown.preventDefault`).
- Anchoring: the popover is `absolute top-full` inside a `relative` wrapper around the input, so it scrolls with the page (no `position: fixed`).
- `results` may be built inline, but memoise it on hot pages (it re-registers on every render of the caller). A component that consumes the shell search config must not itself call `useShellSearch` with inline `results`.
- `results.autoHighlightFirst` (opt-in, default off): while the list is open the first option is active, so Enter alone selects it; it returns to the first option after each results change unless the user arrowed to a key that still exists.
- `ShellSearchOption.group?: string` (#337): consecutive options with the same `group` render as one `role="group"` (`<li>` with `aria-label` = the group name; the visual heading is `aria-hidden` so the name is announced once). The heading is not an option and not in the arrow-key order; keyboard navigation, `aria-activedescendant` and option ids stay linear over all options. Options without `group` render ungrouped; with no group at all the markup is unchanged. Repeating a group name non-consecutively starts a new group; order options so groups are contiguous.
- `results.errorText` + `results.errorRole?: 'alert' | 'status'` (#337, default `'status'`): when `options` is empty, `errorText` replaces `emptyText` (popover opens like `emptyText`) and is rendered with the given role; `emptyText` is always `status`. Copy stays with the consumer.
- IME composition keys (`isComposing`/keyCode 229) are ignored, so Telex/VNI input is never hijacked. The active option is tracked by `key` (survives result refreshes) and scrolled into view; option ids are `useId` + index.
- Exports: `ShellSearchResults`, `ShellSearchOption` from `@/core`. Tests: `core/searchSlot115.test.tsx`, `core/searchSlot337.test.tsx`.

## Files: upload and attachment list (`core/files`)
Imported from `@/core`. All strings Vietnamese. Network goes through the API client's token/refresh (`lib/api/client`); there is never a raw link to `/api/v1/files/...` in the DOM.

- `<AttachmentList entityType entityId upload? canDelete? defaultOpen? />` – the collapsible "Tệp đính kèm (n)" section of `docs/design/05-maintenance-kanban.png` (paperclip, count, chevron; collapsed by default). Loads `GET /files?entityType&entityId` with TanStack Query (key `attachmentsKey(target)`), shows name, size (`1,5 KB`) and date (`dd/MM/yyyy`), empty state "Chưa có tệp đính kèm", error state with retry; optional `errorTraceId` (default: the `traceId` carried by the query error) shows the copyable "Mã theo dõi" (#230). Download button = authenticated `fetch` → `blob` → object URL → temporary `<a download>` → revoke. `canDelete` shows a delete button (`files:write`; wrap with `Can`). `upload={{ module: 'tickets', accept?, maxBytes?, disabled? }}` renders `FileUpload` inside and refreshes the list after an upload. Needs a `QueryClientProvider`.
- `<FileUpload entityType entityId module accept? maxBytes? disabled? label? errorTraceId? onUploaded? />` – button + hidden input. Validates client-side (`validateFile`: empty, > `maxBytes` (default 50 MB, same as the API), `accept` list of MIME types, `type/*` or `.ext`), then multipart `POST /files` via XHR (progress bar, `role="progressbar"`), errors shown in `role="alert"` (server message passed through); a trace id (prop `errorTraceId`, else `traceId` of the thrown error) is shown under it with the copy button (#230).
- Helpers: `validateFile(file, {accept, maxBytes}) → string | null`, `formatBytes`, `uploadFile`, `downloadFile`, `listFiles`, `deleteFile`.
- The entity type must be registered server-side (`FileLinkRegistry`); the feature using the component registers it (e.g. F2 registers `ticket`).

Core's `core/files` uses the shared API transport from `lib/api/client`; it is the only `lib/api` import allowed in core besides the auth session reader.



## Realtime (`core/realtime`, #65)
socket.io client for the API gateway namespace `/realtime`. Server contract (unchanged): handshake `auth: { token: <access JWT> }`; the server joins `org:<id>` from the JWT, so the client never sends an org id. The server disconnects a socket at token `exp`.

- `<RealtimeProvider enabled sessionKey getToken onUnauthorized onGiveUp? invalidations?>` — core may not import `lib/api`, so `components/Providers.tsx` wires it (`enabled = status === 'authed'`, `sessionKey = user?.id`, `getToken = getAccessToken`, `onUnauthorized = refreshSession`). One `RealtimeClient` (one socket) per tab; connects while `enabled`, reconnects when `sessionKey` changes (a stable identity such as the user id, NOT the token or user object: a token refresh does not recycle the socket; the auth callback re-reads the token on every attempt), disconnects on logout/unmount.
- Authorization recovery (`unauthorized` handshake or server disconnect at token expiry) is serialized (one in flight), with exponential backoff + jitter (≈1s, 2s, 4s… cap 30s). A thrown `onUnauthorized` is a transient failure and backs off again. `onUnauthorized` resolving `null` (refresh returned no session) counts as "no new token" and backs off too. After 4 consecutive failures it stops: `client.down` / `useRealtime().down` becomes true (REST keeps working; realtime never logs the user out — REST 401 handling owns the session). After give-up the client keeps probing: every `GIVE_UP_RETRY_MS` (60 s) it runs one refresh + reconnect until a `connect` succeeds (which clears `down`). If the token already changed since the socket authenticated (e.g. a REST 401 refreshed it), recovery reconnects with it and does not call `onUnauthorized` again. The budget resets on a socket `connect`, when `enabled` flips (login/logout) or when `sessionKey` changes (a new user never inherits give-up), never on a token change. Known limit: while `down` every tab (hidden ones too) probes once a minute, even if the refresh keeps failing transiently. No token → no refresh and `connect()` is a no-op.
- `useOrgEvent<T>(eventName, handler)` — subscribes for the component's lifetime; always calls the latest handler; nothing after unmount.
- `useRealtime()` → `{ client, connected }` (e.g. for a "live" indicator).
- Same-origin connection: Next rewrites `/socket.io` and `/socket.io/*` to `API_ORIGIN` (engine.io-client always requests `/socket.io/` and the API only answers that form, so `next.config.mjs` sets `skipTrailingSlashRedirect: true`. This is **global**: `/login/` is served (200) instead of 308 → `/login`; `/api/...` is proxied unchanged. Checked manually; no per-path option exists in Next 15); nginx routes it in production.
- Event payloads are untrusted hints (server-controlled shape, no runtime validation): treat them as a trigger to refetch, narrow with a type guard before using fields.
- No socket → nothing breaks; queries keep their normal fetch/refetch behaviour.

### Invalidation contract
Every event invalidates query-key **prefixes** (`['tickets']` also refreshes `['tickets', filters]`). Core defaults (`defaultInvalidations`):

| Event | Query keys |
|---|---|
| `ticket.created` | `tickets`, `ticket-summary`, `dashboard` |
| `ticket.updated`, `ticket.status_changed` | `tickets`, `ticket`, `ticket-summary`, `dashboard` |
| `alert.updated` | `alerts`, `alert`, `alert-analyses`, `dashboard` |

Roots `alerts`, `alert`, `alert-analyses`, `dashboard` match `lib/api/hooks.ts` today (a test checks it); `tickets`, `ticket`, `ticket-summary` are the reserved ticket roots (hooks land with D6a/D6b — use exactly these). Features extend without editing core: `registerInvalidations({ 'x.y': [['my-key']] })` (returns an unregister fn) or `<RealtimeProvider invalidations={...}>`. Feature queries should use the key roots above (`['tickets', filters]`, `['ticket', id]`, `['ticket-summary']`).

## Design scale (issue #122)

Core tokens render at the mocks' scale at a 1448×1000 viewport. Metrics are mirrored in `scale` (`core/tokens.ts`) and `tokens.css`. Design values are read off `docs/design/01-projects-add.png`/`04`/`07` (1448 px wide); "before" is the main-branch CSS at 5e2b171, "after" was measured in Chromium at 1448×1000 (DTSOLAR data).

| Metric | Design | App before | App after |
|---|---|---|---|
| Sidebar item pitch | 52 px | 50 px (h-11 + gap 6) | 52 px |
| Page title | ≈32 px | 24 px | 32 px |
| Card title | ≈20 px | 18 px | 20 px |
| Body text | ≈15 px | 14 px | 15 px |
| Label | ≈15 px | 14 px | 15 px |
| Input height | ≈40 px | 40 px (text 14) | 40 px (text 15) |
| Button height (md) | ≈42 px | 38 px | ≈42 px |
| Card padding | ≈20 px | 20 px | 20 px |
| Grid gap | ≈12 px | 24 px (feature pages) | token `--spacing-grid-gap` = 12 px; feature grids opt in |

#136: `DatePicker` with `triggerInField` hides the native date indicator (`::-webkit-calendar-picker-indicator`) on its hidden native input; the in-field "Mở lịch" button calls `showPicker()` when the browser supports it; if it is missing or throws, focus stays on the visible text input and manual dd/MM/yyyy entry is the supported path (opening is best-effort, not guaranteed). The default DatePicker path (no `triggerInField`) is unchanged.

New optional props: `Card.headerDivider`, `DatePicker.leadingIcon` / `triggerInField`, `Select.renderValue`, `AreaChart.yTickStep` / `tooltipAbove`, `Timeline.ringDots`.

## Parity scale follow-ups (issue #134)

Method: `docs/design/04/05/07*.png` are 1448×1086 screenshots (~86px browser chrome). Ink bounding boxes and row-separator lines were read with `sharp` pixel scans; "app" values via Chromium at 1448×1000 (DTSOLAR seed, scratch compact table). Screenshots: `/tmp/core134/{before,after}-{dashboard,customers,maintenance}.png`.

| Item | Design measurement | Before | Token / prop |
|---|---|---|---|
| Page title | "Khách hàng" ascender-to-baseline 25px, ink 185–216 → ≈32px bold (agrees with #122; the ledger's "28px" was stale) | 32px/40px already | no change; token stays `--text-page-title: 2rem` (test locks it) |
| DataTable compact rows | row separators in 04 every 41–46.5px, mean 43.4px (rows 1–4: 46) | 50.5px (`py-3`, `px-2`) | `px-1.5 py-[9px]` → 44.5px; `rowActionsHeader` is `whitespace-nowrap` (default "Thao tác" unchanged) |
| StatCard compact | 05 tiles ≈197×107px, delta one line ≈11px | wraps to 3 lines at ~180px | `density="compact"`: `p-3`, 36px icon, 13px label, `text-2xl` value, 11px nowrap delta, ellipsis + `title` tooltip |
| Checklist | 05 shows ticked items muted, no strikethrough | always `line-through` | `strikeDone` (default `true`, unchanged); `false` drops it. Default kept because feature screens may rely on it |
| Kanban compact | 05 columns ≈205px apart by ≈8px, cards ≈196px | `gap-3`, list `px-2` | `density="compact"`: `gap-2`, list `px-1.5`, header `px-2.5` (+≈5px per card; the rest of the 175→190px gap is the drawer width, a feature layout matter) |

## Parity chips / pager / compact fit (issue #140)

Method: designs are ~1448×1086 screenshots (~86 px chrome). Chip, select and label boxes read by scanning pixels with `sharp` (bounding box of the chip fill colour); "app" values from a throwaway harness page (not committed) in Chromium at 1448×1000, table container 822 px, DTSOLAR-like rows (checkbox, icon+name, sm chips, 3 icon actions). Screenshots: `/tmp/core140/`.

| Item | Design measurement | Before | Now (opt-in) |
|---|---|---|---|
| Large chip | 02 header chip "Cao" 87×37 px, "AI hỗ trợ" 117×31 px (incl. icon); table chip "Cao" 65×25; Badge `md` = 20 px tall, 12 px text | no size above `md` | `Badge`/`StatusBadge` `size="lg"` = `px-3 py-1.5 text-sm` → 32 px tall (≈ AI chip 31; "Cao" 37 px can add `className="text-base py-2"`). `md`/`sm` untouched |
| Pager page-size label | 02 footer: "Số dòng/trang" 13 px label + select 66×31 px showing plain "8" | select with "8 / trang" | `DataTable.pageSizeLabel="Số dòng/trang"`: visible `<label>` bound to the select (accessible name = the label), options plain numbers; honours `pageSizePosition`. Unset → the "8 / trang" select with `aria-label="Số dòng mỗi trang"` (unchanged) |
| Compact header fit (04) | table 818 px wide, checkbox col ≈ 50 px to text start (ours 40 + 6 = 46), "Số công trình" header 76 px text | – | **No CSS change needed**: after #135 compact (`px-1.5`, checkbox `w-10`) the 822 px harness table holds all design-04 columns with "Số công trình" (hdr 95 px, 34 px = 1 line) and "Công ty TNHH Minh Long" (row 47 px = 1 line, no overflow). Width sweep: 822 / 800 px single-line; 780 px and below wrap. Comfortable density at 822 wraps (hdr 48 px, row 57 px), so compact is required. Slack ≈ 20 px; if the real /customers page is still short it is its own column content (actions/chip widths), not core padding |
| Small button wrap | "Chạy phát hiện" wrapped in the ~560 px alerts panel | `sm` had no `whitespace-nowrap` | `Button`/`LinkButton` `sm` now `whitespace-nowrap`. Only effect on existing callers: sm labels no longer wrap (none intended to) |
| Stepper compact (05) | drawer ≈ 325 px, 4 steps; labels ≈ 11 px, timestamps ≈ 10 px, circles ≈ 24 px, all on one line | 28 px circles, 12 px labels; "Chờ xác nhận" wraps (32 px tall) in 300 px | `Stepper density="compact"`: `h-6 w-6` circles, 11 px nowrap labels, 10 px nowrap timestamps. At 300 px every label is 16 px tall (1 line), widest "Chờ xác nhận" 71 of 75 px. Default unchanged |

Default rendering is unchanged for `Badge` md/sm, the DataTable footer and `Stepper`; the only default-visible change is `Button sm` nowrap (item 4, requested). Tests: `core/parity140.test.tsx`.

## Shell and shared-component parity (#148)
Measured on docs/design 07/01/02/04/06 at native 1448 px (05 is a different scale and was not used). Tokens in `core/tokens.css`:
| Item | Design | Token / component |
|---|---|---|
| Sidebar | flat navy #112238 (06 #0f1f35, 01 #11243b; JPEG noise), 258 px wide, header divider #1c2c42 | `--color-sidebar`, `--color-sidebar-line` |
| Active nav pill | green gradient, bold white 17.5px. Design is #1f8a3b→#1a9437 (mid #1b9338) but white on it is only 4.41:1/3.94:1, so the shipped stops are #1b7f35→#168036 (white 5.08:1/5.03:1, same hue) | `Sidebar` |
| Nav label / icon / logo | 17.5px medium (ink widths 92/86/82 vs design 93/85/82); icons 28px box (≈23px ink), stroke 2; wordmark 24px extrabold | `Sidebar` |
| Page background | #fcfdfe (five screens avg #fbfbfd–#fdfdfe) | `--color-page` |
| Page title | 33px / 800 / #0f172a (ink width 383 vs 381) | `--text-page-title`, `PageHeader` |
| Top-bar search | 24px magnifier, 16px text | `ShellSearchInput`, `TopBar` |
| Card | 14px radius, 1px #eaedf1, soft shadow `0 2px 10px -2px rgb(15 23 42/.08)` | `Card`, `--color-line-card`, `--shadow-card` |
| DataTable header | band #eef2f3, 14px bold ink | `--color-th-band`, `DataTable` |
| Badge | dashboard-table chip ≈26px tall, 13px semibold = new opt-in `size="chip"`; `sm` (11px, customers/02 tables), `md`, `lg` unchanged | `Badge` |
| Pagination | active = solid `--color-pager` #0a8723 (design #0d8c26, darkened for ≥4.5:1 with white), 30px buttons, numbers borderless, prev/next bordered; a disabled prev/next is no longer faded (the design keeps it dark) | `DataTable` |
| Select | plain `Select` and the page-size select are now `appearance-none` with a custom chevron (the design has no native arrows) | `Select`, `DataTable` |
Unmeasured/approximate: sidebar photo (a local SVG replaces the CC0 photo; it is an illustration, not a pixel match). Card title icon size (~24px) is page-level (`icon` prop) and unchanged.

## Opt-in props added in #161 (defaults render unchanged)
- Charts (all): `ariaLabel` (accessible name when `title=""`; figure + text-alternative caption use it), `tooltipFormatter(value, name) => string` (XY charts; the tooltip row reads exactly that text, e.g. `Công suất: 61,2 MWp`; applied to rich and plain `AreaChart` rows alike, `tooltipExtra` rows kept; screen 06 adopts it separately).
- `LineChart`, `ComboChart`, `AreaChart`: `lineWidth` (default 2). `BarChart` has none.
- `ComboChart`: `barGradient`, `barLabelSize` (12), `barLabelWeight` (600), `markerRadius` (4).
- `DonutChart`: `ringRadii=[innerPct, outerPct]` (overrides `ring`), `segmentLabelSize` (11), `legendNameSize`, `legendNameWeight`, `legendValueSize` (right legend).
- `Textarea`: `leadingIcon` (top-left), `counterInField` (with `limit`: `68 / 500` bottom-right inside the field).
- `DatePicker`: `trailingIcon` (right; with `triggerInField` the transparent calendar button stays clickable above it).
- `Card`: `compactHeader` (tighter header gap/divider padding).


## Exact-match pass (#168)
Measured against the six designs (tolerance ±1px geometry, CIEDE2000 ΔE ≤ 3); proofs in `docs/design/proof/`.
- **Tokens:** `--color-ink` is now `#000000` (design body ink is pure black), `--text-page-title` 31px (PageHeader: weight 900, `tracking-[0.016em]`, ink; Inter is narrower than the design font, so 31px + tracking matches both glyph height ±1 and width ±1; the title block sits 6px lower, content unchanged), `--text-body` 14.55px (width-matched to the design body line; `Text` body/label use the tokens).
- **Shell:** logo 46×32 + 25px wordmark; bell/org chip re-spaced (bell ink x≈1162, divider 1220, 38px avatar, 17.15px semibold org code, 2px icon stroke); active nav label medium (was bold), 18px labels; main top padding +4px.
- **DataTable:** compact header band is now 46px (was 38; designs 02/04), `Column.align: 'center'` (opt-in centred numeric column), selected row = 1.5px border in the state green `#16a34a` (decision 5; the design is brighter), chevrons 20px `slate-700`, pager numbers and prev/next all bordered, footer text 15px ink. Body text stays 13px: Inter at the design's glyph height (15px) wraps the 02 alerts table (rows 51→67px), so a larger body needs wider columns on the page first.
- **FilterBar:** the reset link is navy (`#001343`), not green.
- **Badge/StatusBadge:** `dark` (near-black chip text per tone), `StatusBadge icon="hollow-dot" | "dot"`, `size="chip"` slimmer (25px, weight 500).
- **StatCard (opt-in):** `tileSize` (60 for 07/04, 58 for 06), `valueSize` (32 / 36), `solidIcon`, `deltaGlyphSize` (≈11). Defaults unchanged.
- **Input `type="number"`:** shows the ⌃⌄ stepper glyph (buttons "Tăng"/"Giảm" drive native `stepUp/stepDown`; native spinners hidden).
- **Card:** `headerDivider` (already present) covers K1; it is opt-in.
- Feature pages that still hard-code their own `<h1>` (customers, projects/add, maintenance) do not get the new title until they use `PageHeader`.

## Exact-match pass: charts, Kanban, Checklist (#171, all opt-in, defaults unchanged)
- `AxisLook` (ComboChart, AreaChart): `tickSize`, `tickColor`, `tickLines`, `tickMargin`, `axisColor`, `gridStyle: 'dashed'|'solid'`, `gridColor`, `axisTitleSize`, `axisTitleColor`. On AreaChart `yAxisTitleSize` wins over `axisTitleSize`.
- `ComboChart`: `barGradientColors` (even, opaque stops, with `barGradient`), `barLabelColor`, `barCategoryGap`, `legendColor`, `legendSize`, `yAxisWidth`, `yAxisWidthRight`, `yTickInterval` (explicit; `0` shows every tick; `tickSize` never changes the interval).
- `AreaChart`: `areaFill: [top, base]` (opaque), `crosshair: 'dashed'`, `gridVertical`, `markerRadius`, `tooltipBold`, `tooltipExtra[].color`.
- `DonutChart`: `fromTop` (clockwise from 12 o'clock), `segmentStroke`, `legendSwatchSize`, `legendLayout {gap, itemGap, offsetY}`, `textColor`, `DonutDatum.legendColor`.
- `Kanban`: `headerVariant: 'prominent'` (bold title, 20px tone-coloured icon, tinted band), `headerSize` (px, default 16), per-column `titleSize`; `selectedStyle: 'thin'` (1px #42c14b, no focus-within ring; `:focus-visible` ring kept).
- `Checklist`: `boxSize` (px), `muteDone` (default `true`), `titleStyle: 'strong'`.

## PageHeader vertical metrics (#177)
`PageHeader` spacing changed from `mt-1.5 / mb-[18px]` to `mt-1 / mb-5`: the title moves up 2px and the content below stays where it was (-2 + 2). Measured app minus design at 1448×1000 (+86px chrome), first glyph of the title (cap top / baseline) and first card border; "before" is the previous values.

| Screen | Title top before → after | Title baseline before → after | First content top before → after |
|---|---|---|---|
| 07 dashboard (PageHeader) | +1 → -1 | +1 → -1 | -1 → -1 |
| 02 alerts (PageHeader) | +3 → +1 | +2 → 0 | 0 → 0 |
| 06 site monitoring (PageHeader) | +4 → +2 | +2 → 0 | +5 → +5 |
| 01 projects/add (own h1) | -3 | -4 | -6 |
| 04 customers (own h1) | -3 | -5 | -11 |
| 05 maintenance (own h1, design at another scale) | +15 | +20 | +44 (not fitted) |

One core value cannot do better: the design font's cap height varies by screen (21-23px; Inter 21px), so title top and baseline cannot both match within ±1px; the baseline is matched on 02/06 and top is within ±2px (06 is +2 because the design's "G" overshoots).

Per-page offsets for the feature lanes: 06 content top +5 (page gap under the header is 5px too large, e.g. `space-y-5` → 15px for the first block); 01 own h1 title 3-4px too high and content 6px too high (use `PageHeader` to inherit the fit, then re-measure); 04 own h1 3-5px too high and content 11px too high (same); 05 not fitted (design scale, decision 4 open). The 06 date control top moves with the header: +4 → +2.
