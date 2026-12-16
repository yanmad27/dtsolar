module.exports = {
  rootDir: '.',
  testRegex: '(test/.*\\.e2e-spec|src/.*\\.spec)\\.ts$',
  // No spec may be skipped: CI (scripts/ci/pg-guards.mjs no-ignore) fails if anything but jest's default is ignored here.
  testPathIgnorePatterns: ['/node_modules/'],
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json', diagnostics: false }] },
  setupFiles: ['<rootDir>/test/env.ts'],
  testEnvironment: 'node',
  testTimeout: 30000,
};
