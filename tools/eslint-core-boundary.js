// Local ESLint rule: deny-by-default imports for core code (CLAUDE.md "Core vs features").
// A file in a core path may import only: other core paths, Node built-ins / npm packages,
// `@dt/shared` (public entry), and the narrow infrastructure ALLOWLIST below.
// Anything else (feature dirs, new dirs, cross-workspace relative imports, computed dynamic imports) is an error.
// Extend ALLOWLIST only through a `core`-labelled issue.
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

export const CORE_PATHS = [
  'apps/api/src/core/',
  'apps/api/src/common/',
  'apps/api/src/database/migrations/helpers/',
  'apps/web/src/core/',
  'packages/shared/src/core/',
];

// File-level infrastructure exceptions (repo-relative, no extension).
export const ALLOWLIST = [
  // api: typed env + redis connection options are plain config, consumed by core queue/common module
  'apps/api/src/config/config.module',
  'apps/api/src/config/env',
  'apps/api/src/config/redis',
  // api: core tenant entity / file links reference the Organization and File tables
  'apps/api/src/database/entities/file.entity',
  'apps/api/src/database/entities/organization.entity',
  // web: core permission gate reads the session from the auth client
  'apps/web/src/lib/api/auth',
  // web: core file upload/download need the in-memory access token + single-flight refresh of the API client
  'apps/web/src/lib/api/client',
];

const rel = (abs) => path.relative(ROOT, abs).split(path.sep).join('/');
const local = (...segs) => rel(path.resolve(ROOT, ...segs));
const inCore = (t) => CORE_PATHS.some((c) => `${t}/`.startsWith(c));
const EXTS = ['', '.ts', '.tsx', '.js', '.mjs', '.cjs'];
const allowed = (t) => ALLOWLIST.some((a) => EXTS.some((e) => t === a + e));

// Returns repo-relative local target, or null when the specifier is an external package / built-in.
function resolveLocal(fileRel, source) {
  if (source.startsWith('.')) return local(path.dirname(fileRel), source);
  if (source.startsWith('@/') && fileRel.startsWith('apps/web/')) return local('apps/web/src', source.slice(2));
  if (fileRel.startsWith('apps/api/') && source.startsWith('src/')) return local('apps/api', source); // tsconfig baseUrl "."
  return null;
}

export default {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      bad: 'Core may not import "{{source}}": it is not core, @dt/shared, a package or an allowlisted infrastructure file. Open a `core` issue to extend the allowlist or move the code.',
      computed: 'Core may not use computed dynamic imports/requires; use a string literal.',
    },
  },
  create(context) {
    const fileRel = rel(path.resolve(ROOT, context.filename));
    if (!CORE_PATHS.some((c) => fileRel.startsWith(c))) return {};
    const check = (node, source) => {
      if (source === '@dt/shared') return;
      const target = resolveLocal(fileRel, source);
      if (target === null) {
        if (source.startsWith('@dt/shared/')) context.report({ node, messageId: 'bad', data: { source } });
        return;
      }
      if (!inCore(target) && !allowed(target)) context.report({ node, messageId: 'bad', data: { source } });
    };
    const checkExpr = (node, expr) => {
      if (expr.type === 'Literal' && typeof expr.value === 'string') return check(node, expr.value);
      if (expr.type === 'TemplateLiteral' && expr.expressions.length === 0) return check(node, expr.quasis[0].value.cooked);
      context.report({ node, messageId: 'computed' });
    };
    return {
      ImportDeclaration: (n) => check(n, n.source.value),
      ExportAllDeclaration: (n) => check(n, n.source.value),
      ExportNamedDeclaration: (n) => n.source && check(n, n.source.value),
      ImportExpression: (n) => checkExpr(n, n.source),
      CallExpression: (n) => {
        if (n.callee.type === 'Identifier' && n.callee.name === 'require' && n.arguments[0]) checkExpr(n, n.arguments[0]);
      },
      TSImportEqualsDeclaration: (n) => {
        const r = n.moduleReference;
        if (r.type === 'TSExternalModuleReference') checkExpr(n, r.expression);
      },
    };
  },
};
