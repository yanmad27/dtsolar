import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import coreBoundary from './tools/eslint-core-boundary.js';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/dist-worker/**', '**/node_modules/**', 'docs/**', '**/.next/**', '**/next-env.d.ts'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  { files: ['**/*.cjs'], rules: { '@typescript-eslint/no-require-imports': 'off' } },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    files: [
      'apps/api/src/core/**/*.ts',
      'apps/api/src/common/**/*.ts',
      'apps/api/src/database/migrations/helpers/**/*.ts',
      'apps/web/src/core/**/*.{ts,tsx}',
      'packages/shared/src/core/**/*.ts',
    ],
    plugins: { 'core-boundary': { rules: { 'no-feature-imports': coreBoundary } } },
    rules: { 'core-boundary/no-feature-imports': 'error' },
  },
);
