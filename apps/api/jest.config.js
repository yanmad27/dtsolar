module.exports = {
  rootDir: '.',
  testRegex: '(test/.*\\.e2e-spec|src/.*\\.spec)\\.ts$',
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json', diagnostics: false }] },
  setupFiles: ['<rootDir>/test/env.ts'],
  testEnvironment: 'node',
  testTimeout: 30000,
};
