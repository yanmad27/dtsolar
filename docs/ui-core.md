# UI core (`apps/web/src/core`)

Import everything from `@/core`. Core never imports from `app/` or features and never fetches data. Features compose these; they do not add their own styling for the pieces below. (Composites — DataTable, KPI card, drawer, charts, catalog — are added by issue #4.)

## Tokens
Defined in `core/tokens.css` (Tailwind v4 `@theme`, imported by `app/globals.css`); TS mirror in `core/tokens.ts` (`colors`) for charts.
- Brand: `brand-50…900` (primary `brand-600` #16a34a; sidebar gradient `brand-800→900`).
- Severity: `sev-high` (Cao, red), `sev-medium` (Trung bình, orange), `sev-low` (Thấp, blue), each with `-bg`.
- Surfaces/text: `surface`, `page`, `line`, `ink`, `muted`. Radii `rounded-control`/`rounded-card`; shadows `shadow-card`/`shadow-pop`; font `font-sans` (Inter).

## Layout
- `AppShell` — dark-green sidebar + top bar. Props: `nav`, `organizationName/Code`, `userName`, `onLogout`. `components/Shell.tsx` wires it to auth and the sidebar entries.
- `PageHeader({title, description?, actions?})`, `Card({title?, actions?})`.

## Primitives
`Button` (primary/secondary/danger/ghost, sm/md, `loading`), `Input`, `Textarea`, `Select` (`options`, `placeholder`), `Checkbox`, `DatePicker` (masked dd/MM/yyyy text input, ISO value in/out, native picker button; helpers `formatDateVi`/`parseDateVi`), `Badge`, `StatusBadge({kind:'severity'|'ticket'|'site', value})`, `Tabs` (controlled, arrow-key navigation).
- Text fields take `id` + `label` (always labelled), optional `error` (`aria-invalid`, `role=alert`) and `hint`.
- Status maps live in `core/status.ts` (`ticketStatus`, `siteStatus`, `severityStatus`); unknown values fall back to a neutral badge with the raw value.
- Focus rings on every interactive element; all built-in copy is Vietnamese.

## Tests
`npm test -w @dt/web` — `src/core/core.test.tsx` renders primitives with `react-dom/server` (no extra deps).
