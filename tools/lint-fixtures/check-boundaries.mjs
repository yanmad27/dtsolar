// Proves the core-boundary lint rule fires on deliberate violations (virtual files, nothing on disk) and
// stays quiet on legal imports. Run by `npm run lint`.
import { ESLint } from 'eslint';

const A = 'apps/api/src/core/x.ts';
const W = 'apps/web/src/core/x.tsx';
const cases = [
  // existing feature dirs
  { file: 'apps/api/src/common/x.ts', code: "import { a } from '../auth/jwt';", bad: true },
  { file: A, code: "export * from '../modules/customers/customers.service';", bad: true },
  { file: 'apps/api/src/database/migrations/helpers/x.ts', code: "import { a } from '../../../users/users.service';", bad: true },
  { file: W, code: "import { a } from '@/components/Shell';", bad: true },
  { file: 'apps/web/src/core/ui/x.tsx', code: "import { a } from '../../app/layout';", bad: true },
  { file: 'packages/shared/src/core/x.ts', code: "import { a } from '../features/auth';", bad: true },
  // P1 deny-by-default: unknown dir, cross-workspace, non-allowlisted infra, @dt/shared deep import
  { file: A, code: "import { a } from '../future-feature/x';", bad: true },
  { file: A, code: "import { a } from '../queue/x';", bad: true },
  { file: A, code: "import { a } from '../config/other';", bad: true },
  { file: W, code: "import { a } from '../../../../../packages/shared/src/features/auth';", bad: true },
  { file: W, code: "import { a } from '@/lib/api/hooks';", bad: true },
  { file: A, code: "import { a } from '@dt/shared/src/features/auth';", bad: true },
  { file: A, code: "import { a } from '../config/env.feature';", bad: true },
  { file: A, code: "import { a } from '../database/entities/file.entity.feature';", bad: true },
  { file: A, code: "import { a } from '../config/env/extra';", bad: true },
  // P2 alias traversal
  { file: W, code: "import { a } from '@/core/../components/Shell';", bad: true },
  { file: W, code: "import { a } from '@/../src/components/Shell';", bad: true },
  // P2 api baseUrl bare specifier
  { file: A, code: "import { a } from 'src/auth/auth.service';", bad: true },
  // P2 dynamic / require forms
  { file: A, code: "const m = import('../demo/demo.module');", bad: true },
  { file: A, code: 'const m = import(`../auth/jwt`);', bad: true },
  { file: A, code: "const n = 'x'; const m = import(`../${n}/jwt`);", bad: true },
  { file: A, code: "const n = 'x'; const m = import(n);", bad: true },
  { file: A, code: "const m = require('../auth/jwt');", bad: true },
  // legal
  { file: A, code: "import { a } from '../database/entities/file.entity'; import b from '../common/guards'; import c from '../config/env'; import d from '../config/env.ts';", bad: false },
  { file: A, code: "import { a } from '@dt/shared'; import { b } from 'typeorm'; import { c } from 'node:path'; import d from 'src/core/errors';", bad: false },
  { file: A, code: "const m = import('./errors'); const n = import(`../common/guards`);", bad: false },
  { file: W, code: "import { a } from '@/lib/api/auth'; import { b } from './ui/Button'; import { c } from '@/core/cn'; import r from 'react';", bad: false },
  { file: 'packages/shared/src/core/x.ts', code: "import { a } from './y';", bad: false },
  // features may import core and anything else
  { file: 'apps/api/src/modules/customers/x.ts', code: "import { a } from '../../../core'; import { b } from '../../auth/jwt';", bad: false },
  { file: 'apps/web/src/app/x.tsx', code: "import { a } from '@/core';", bad: false },
];

const eslint = new ESLint({ cwd: process.cwd() });
let failed = 0;
for (const c of cases) {
  const [res] = await eslint.lintText(c.code, { filePath: c.file });
  const hits = res.messages.filter((m) => m.ruleId === 'core-boundary/no-feature-imports').length;
  const fatal = res.messages.filter((m) => m.fatal || !m.ruleId).length; // parse errors must never pass as "clean"
  const ok = fatal === 0 && (c.bad ? hits > 0 : hits === 0);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${c.bad ? 'violation flagged' : 'legal import clean'}: ${c.file} :: ${c.code}`);
}
if (failed) { console.error(`${failed} boundary fixture(s) failed`); process.exit(1); }
console.log('core-boundary fixtures: all behaved as expected');
