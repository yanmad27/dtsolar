// Local ESLint rule: core code never imports feature code (CLAUDE.md "Core vs features").
// Resolves relative / `@/` imports to repo-relative paths and checks them against forbidden prefixes.
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

// Core path prefix -> forbidden (feature / non-core) prefixes. Features may import core freely.
export const BOUNDARIES = [
  {
    core: ['apps/api/src/core/', 'apps/api/src/common/', 'apps/api/src/database/migrations/helpers/'],
    forbidden: ['modules', 'auth', 'users', 'organizations', 'ai', 'demo', 'health'].map((m) => `apps/api/src/${m}/`),
  },
  {
    core: ['apps/web/src/core/'],
    forbidden: ['apps/web/src/app/', 'apps/web/src/components/'],
  },
  {
    core: ['packages/shared/src/core/'],
    forbidden: ['packages/shared/src/features/'],
  },
];

const rel = (abs) => path.relative(ROOT, abs).split(path.sep).join('/');

function resolveTarget(fileRel, source) {
  if (source.startsWith('.')) return rel(path.resolve(ROOT, path.dirname(fileRel), source));
  if (source.startsWith('@/') && fileRel.startsWith('apps/web/')) return `apps/web/src/${source.slice(2)}`;
  return null;
}

export default {
  meta: { type: 'problem', schema: [], messages: { bad: 'Core must not import feature code ({{target}}). Move the dependency into core via a `core` issue.' } },
  create(context) {
    const fileRel = rel(context.filename.startsWith('/') ? context.filename : path.resolve(ROOT, context.filename));
    const rule = BOUNDARIES.find((b) => b.core.some((c) => fileRel.startsWith(c)));
    if (!rule) return {};
    const check = (node, source) => {
      if (typeof source !== 'string') return;
      const target = resolveTarget(fileRel, source);
      if (target && rule.forbidden.some((f) => `${target}/`.startsWith(f))) context.report({ node, messageId: 'bad', data: { target: source } });
    };
    return {
      ImportDeclaration: (n) => check(n, n.source.value),
      ExportAllDeclaration: (n) => check(n, n.source.value),
      ExportNamedDeclaration: (n) => n.source && check(n, n.source.value),
      ImportExpression: (n) => n.source.type === 'Literal' && check(n, n.source.value),
    };
  },
};
