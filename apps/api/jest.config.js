// TEMPORARY (#304, PostgreSQL migration): specs that cannot pass until entities, the PostgreSQL baseline migration and the
// raw-SQL ports land (sub-PRs 3-7). Each later sub-PR removes the specs it makes pass; sub-PR 7 empties the list and CI then
// fails if it is non-empty. CI ratchet: scripts/ci/pg-guards.mjs ratchet (list may never grow vs. the base branch).
// Keep one path per line, relative to apps/api.
const PG_PENDING = [
  'test/alerts.e2e-spec.ts',
  'test/app.e2e-spec.ts',
  'test/auth-grace.e2e-spec.ts',
  'test/clock.e2e-spec.ts',
  'test/core.e2e-spec.ts',
  'test/customer-journey.e2e-spec.ts',
  'test/customers-code.e2e-spec.ts',
  'test/customers-list.e2e-spec.ts',
  'test/customers.e2e-spec.ts',
  'test/dashboard.e2e-spec.ts',
  'test/demo-reset.e2e-spec.ts',
  'test/files.e2e-spec.ts',
  'test/guards.e2e-spec.ts',
  'test/integrations-demo-allowance.e2e-spec.ts',
  'test/integrations-due.e2e-spec.ts',
  'test/journey-suggestions.e2e-spec.ts',
  'test/logs.e2e-spec.ts',
  'test/monitoring-f7.e2e-spec.ts',
  'test/monitoring-vendor-default-day.e2e-spec.ts',
  'test/onboarding.e2e-spec.ts',
  'test/realtime.e2e-spec.ts',
  'test/relay.e2e-spec.ts',
  'test/reports-impact.e2e-spec.ts',
  'test/search-bell.e2e-spec.ts',
  'test/seed-alerts-tickets.e2e-spec.ts',
  'test/seed-endpoints.e2e-spec.ts',
  'test/seed-fixture.e2e-spec.ts',
  'test/seed-telemetry.e2e-spec.ts',
  'test/signup.e2e-spec.ts',
  'test/sites-draft.e2e-spec.ts',
  'test/sites.e2e-spec.ts',
  'test/support-github-app.e2e-spec.ts',
  'test/support-reports.e2e-spec.ts',
  'test/telemetry.e2e-spec.ts',
  'test/tickets-kpi.e2e-spec.ts',
  'test/tickets.e2e-spec.ts',
  'test/worker.e2e-spec.ts',
];

module.exports = {
  rootDir: '.',
  testRegex: '(test/.*\\.e2e-spec|src/.*\\.spec)\\.ts$',
  // Setting this option replaces jest's default ['/node_modules/'], so it stays first.
  testPathIgnorePatterns: ['/node_modules/', ...PG_PENDING.map((p) => `<rootDir>/${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)],
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json', diagnostics: false }] },
  setupFiles: ['<rootDir>/test/env.ts'],
  testEnvironment: 'node',
  testTimeout: 30000,
};
