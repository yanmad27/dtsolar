// Proves the core-boundary lint rule fires on deliberate violations (virtual files, nothing on disk) and
// stays quiet on legal imports. Run by `npm run lint`.
import { ESLint } from 'eslint';

const cases = [
  { file: 'apps/api/src/common/x.ts', code: "import { a } from '../auth/jwt';", bad: true },
  { file: 'apps/api/src/core/x.ts', code: "export * from '../modules/customers/customers.service';", bad: true },
  { file: 'apps/api/src/core/x.ts', code: "const m = import('../demo/demo.module');", bad: true },
  { file: 'apps/api/src/database/migrations/helpers/x.ts', code: "import { a } from '../../../users/users.service';", bad: true },
  { file: 'apps/web/src/core/x.tsx', code: "import { a } from '@/components/Shell';", bad: true },
  { file: 'apps/web/src/core/ui/x.tsx', code: "import { a } from '../../app/layout';", bad: true },
  { file: 'packages/shared/src/core/x.ts', code: "import { a } from '../features/auth';", bad: true },
  { file: 'apps/api/src/core/x.ts', code: "import { a } from '../database/entities/file.entity'; import b from '../common/guards';", bad: false },
  { file: 'apps/web/src/core/x.tsx', code: "import { a } from '@/lib/api/auth'; import { b } from './ui/Button';", bad: false },
  { file: 'apps/api/src/modules/customers/x.ts', code: "import { a } from '../../../core'; import { b } from '../../auth/jwt';", bad: false },
  { file: 'apps/web/src/app/x.tsx', code: "import { a } from '@/core';", bad: false },
];

const eslint = new ESLint({ cwd: process.cwd() });
let failed = 0;
for (const c of cases) {
  const [res] = await eslint.lintText(c.code, { filePath: c.file });
  const hits = res.messages.filter((m) => m.ruleId === 'core-boundary/no-feature-imports').length;
  const ok = c.bad ? hits > 0 : hits === 0;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${c.bad ? 'violation flagged' : 'legal import clean'}: ${c.file} :: ${c.code}`);
}
if (failed) { console.error(`${failed} boundary fixture(s) failed`); process.exit(1); }
console.log('core-boundary fixtures: all behaved as expected');
