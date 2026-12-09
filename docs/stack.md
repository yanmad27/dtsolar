# Stack decision record

Status: accepted (hackathon, HT Techfest final demo). Non-goals: pixel-perfect UI, real FusionSolar integration, real LLM, production auth, deploy.

| Choice | Why |
|---|---|
| npm workspaces monorepo | One install/one repo; `@helio/domain` shared by api and web with no publishing step. |
| `@helio/domain` (types, seed, analyzer interface) | Single source of truth for types, so UI and API cannot drift. |
| Fastify 5 + TypeScript (`tsx watch`, port 3001) | High-throughput Node backend that shares TS types with the UI via the domain package; fast to iterate. |
| In-memory deterministic seed data | Zero infrastructure and a reproducible demo (same numbers every run). Resets on restart. |
| Mock bearer auth | Enough for tenant login in the demo; production auth is a non-goal. |
| Vite + React 19 SPA (port 5173, proxy `/api` → 3001) | Fast HMR, light runtime; no SSR needed for an authenticated dashboard. |
| Tailwind v4 | Fast styling to approximate the mockups. |
| React Router | Route set matches the mockup URLs. |
| TanStack Query | Caching and request dedupe; mutations invalidate lists (e.g. ticket created → kanban refresh). |
| Recharts, lucide-react | Charts (bar+line, donut, area) and icons used in the mockups. |
| `RootCauseAnalyzer` interface + `StubRootCauseAnalyzer` | AI behind an interface: the stub returns canned, deterministic analysis now; a real LLM implementation drops in later without touching routes/UI. |
| Vite pinned to `^7` | Matches the Vitest version in use. |
| Vitest | Same tooling as Vite, one `npm test`. |

## Consequences
- State is lost on API restart; seeds must contain everything the demo needs (incl. the `long-an-1` output-drop alert).
- No persistence, no real device data; time series are generated deterministically.
