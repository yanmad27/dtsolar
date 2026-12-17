/**
 * Redaction utility (issue #211). One implementation for the api logger, web diagnostics and report pipeline.
 * Pure, dependency-free, idempotent, never throws. Rules: design "Redaction" (key tokens + string patterns).
 */
export const REDACTED = '[REDACTED]';

export interface RedactOptions {
  /** Also mask e-mail local parts and Vietnamese phone numbers (default off). */
  pii?: boolean;
  maxDepth?: number;
  maxString?: number;
  maxKeys?: number;
  maxItems?: number;
}

const LIMITS = { maxDepth: 6, maxString: 2000, maxKeys: 100, maxItems: 200 };
const PRE_CUT = 10_000; // bound regex cost on huge strings before redacting

const SENSITIVE_TOKENS = new Set([
  'password', 'passwd', 'pwd', 'secret', 'secrets', 'token', 'tokens', 'authorization', 'cookie', 'cookies',
  'credential', 'credentials', 'jwt', 'otp', 'cvv', 'cvc', 'card',
]);
const SENSITIVE_PAIRS = ['api+key', 'access+key', 'private+key', 'secret+key', 'signing+key', 'set+cookie'];

/** Lower-case word tokens of a key, split on camelCase, snake_case, kebab-case, digits and other separators. */
export function keyTokens(key: string): string[] {
  return key
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z]+/)
    .filter(Boolean)
    .map((t) => t.toLowerCase());
}

const GLUED = /password|passwd|passphrase|passcode|secret|apikey|accesskey|privatekey|signingkey|accesstoken|refreshtoken|sessiontoken|authtoken|authorization|bearer|credential/;
const WEAK_TOKENS = new Set(['token', 'tokens']);

function sensitiveKey(key: string, includeWeak: boolean): boolean {
  const t = keyTokens(key);
  if (t.some((x) => SENSITIVE_TOKENS.has(x) && (includeWeak || !WEAK_TOKENS.has(x)))) return true;
  for (let i = 0; i < t.length - 1; i++) if (SENSITIVE_PAIRS.includes(`${t[i]}+${t[i + 1]}`)) return true;
  return GLUED.test(t.join(''));
}

/** Whole-token match: `refreshToken`, `x-api-key`, `Set-Cookie` yes; `sessionId`, `traceId`, `discard`, `cardinality` no. */
export function isSensitiveKey(key: string): boolean {
  return sensitiveKey(key, true);
}

// Anywhere in a line: cookies run to the end of the line, authorization values to the next ';' or line end.
const COOKIE_HEADER = /(?<![\w-])((?:set-)?cookie[ \t]*:[ \t]*)[^\r\n]*/gi;
const AUTH_HEADER = /(?<![\w-])((?:proxy-)?authorization[ \t]*:[ \t]*)[^;\r\n]*/gi;
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const TOKEN_PATTERNS: RegExp[] = [
  /\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, // JWT
  /\bsk-ant-[\w-]+/g,
  /\b(?:ghp|gho|ghs|ghu|ghr)_\w{10,}/g,
  /\bgithub_pat_\w+/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[abp]-[\w-]+/g,
];
const URL_USERINFO = /((?<![\w+.-])[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+):[^\s/@]+@/gi;
const KEY_VALUE = /((?<![\w-])[A-Za-z][\w-]*)(["']?[ \t]*[=:][ \t]*)("[^"\r\n]*"|'[^'\r\n]*'|[^\s&;,"']+)/g;
const HEX_RUN = /\b[A-Fa-f0-9]{32,}\b/g;
const B64_RUN = /[A-Za-z0-9+]{32,}={0,2}/g;
const EMAIL = /(?<![A-Za-z0-9._%+-])([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g;
const VN_PHONE = /(?<![\d*])(?:\+?84|0)(?:[ .-]?\d){8,9}(?!\d)/g;

/** Strip secrets from free text. Idempotent. */
export function redactString(input: string, opts: Pick<RedactOptions, 'pii'> & { maxLen?: number } = {}): string {
  const cut = opts.maxLen ?? PRE_CUT;
  let s = input.length > cut ? `${input.slice(0, cut)}…[truncated]` : input;
  s = s.replace(COOKIE_HEADER, `$1${REDACTED}`);
  s = s.replace(AUTH_HEADER, `$1${REDACTED}`);
  s = s.replace(BEARER, `Bearer ${REDACTED}`);
  for (const re of TOKEN_PATTERNS) s = s.replace(re, REDACTED);
  s = s.replace(URL_USERINFO, `$1:${REDACTED}@`);
  s = s.replace(KEY_VALUE, (m, k: string, sep: string, v: string) => (isSensitiveKey(k) && v !== REDACTED ? `${k}${sep}${REDACTED}` : m));
  s = s.replace(HEX_RUN, REDACTED);
  s = s.replace(B64_RUN, (m) => (/[a-z]/.test(m) && /[A-Z]/.test(m) && /\d/.test(m) ? REDACTED : m));
  if (opts.pii) {
    s = s.replace(EMAIL, '$1***@$2');
    s = s.replace(VN_PHONE, (m) => `***${m.replace(/\D/g, '').slice(-4)}`);
  }
  return s;
}

/** Drop the hash, mask values of sensitive query keys and URL credentials. Works for absolute and relative URLs. */
export function sanitizeUrl(url: string): string {
  const noHash = url.split('#')[0];
  const q = noHash.indexOf('?');
  const base = redactString(q < 0 ? noHash : noHash.slice(0, q));
  if (q < 0) return base;
  const query = noHash.slice(q + 1).split('&').map((kv) => {
    const eq = kv.indexOf('=');
    if (eq < 0) return kv;
    let key = kv.slice(0, eq);
    try { key = decodeURIComponent(key); } catch { /* keep raw */ }
    return isSensitiveKey(key) ? `${kv.slice(0, eq)}=${REDACTED}` : redactString(kv);
  }).join('&');
  return `${base}?${query}`;
}

/** Make text safe to render into GitHub markdown: no @mentions, no #123 autolinks, no HTML comments. */
export function neutralizeText(s: string): string {
  return s
    .replace(/<!--/g, '').replace(/-->/g, '')
    .replace(/</g, '&lt;')
    .replace(/!(?=\[)/g, '!\u200b') // no image embeds
    .replace(/`{3}/g, '`\u200b``') // cannot open or close a fence
    .replace(/@/g, '@\u200b').replace(/#(?=\d)/g, '#\u200b');
}

/** Wrap text in a code fence longer than any backtick run inside it, so it cannot break out. */
export function fenceCode(text: string, lang = ''): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((r) => r.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}${lang.replace(/[^\w+-]/g, '')}\n${text}\n${fence}`;
}

const isPlainish = (v: object): boolean => { const p = Object.getPrototypeOf(v); return p === Object.prototype || p === null; };

/** OpenTelemetry ids are not secrets: `traceId`/`otelTraceId` = exactly 32 lowercase hex, `spanId` = exactly 16. Any other key or shape is masked as usual. */
const isOtelId = (k: string, v: unknown): v is string =>
  typeof v === 'string' && ((k === 'traceId' || k === 'otelTraceId') ? /^[0-9a-f]{32}$/.test(v) : k === 'spanId' && /^[0-9a-f]{16}$/.test(v));

/** Deep-redact any value into a JSON-safe copy. Depth/size limited, circular-safe, never throws. */
export function redactValue(value: unknown, options: RedactOptions = {}): unknown {
  const o = { ...LIMITS, ...options };
  const stack = new Set<object>();
  const str = (s: string): string => {
    const r = redactString(s, { pii: o.pii, maxLen: o.maxString * 2 });
    return r.length > o.maxString ? `${r.slice(0, o.maxString)}…` : r;
  };
  const walk = (v: unknown, depth: number): unknown => {
    try {
      if (v === null || v === undefined || typeof v === 'boolean' || typeof v === 'number') return v;
      if (typeof v === 'string') return str(v);
      if (typeof v === 'bigint') return v.toString();
      if (typeof v === 'symbol') return v.toString();
      if (typeof v === 'function') return '[Function]';
      const obj = v as object;
      if (stack.has(obj)) return '[Circular]';
      if (depth >= o.maxDepth) return '[Truncated]';
      if (obj instanceof Date) return Number.isNaN(obj.getTime()) ? null : obj.toISOString();
      stack.add(obj);
      try {
        if (obj instanceof Error) {
          return { name: obj.name, message: str(obj.message), ...(obj.stack ? { stack: str(obj.stack) } : {}) };
        }
        if (Array.isArray(obj)) {
          const out = obj.slice(0, o.maxItems).map((x) => walk(x, depth + 1));
          if (obj.length > o.maxItems) out.push(`[+${obj.length - o.maxItems} more]`);
          return out;
        }
        if (!isPlainish(obj)) return `[${(obj as { constructor?: { name?: string } }).constructor?.name ?? 'Object'}]`;
        const out: Record<string, unknown> = {};
        const keys = Object.keys(obj);
        for (const k of keys.slice(0, o.maxKeys)) {
          let val: unknown;
          try { val = (obj as Record<string, unknown>)[k]; } catch { val = '[UNREDACTABLE]'; }
          const counter = (typeof val === 'number' || typeof val === 'boolean') && !sensitiveKey(k, false); // tokenCount, maxTokens
          if (isOtelId(k, val)) { out[k] = val; continue; }
          out[k] = isSensitiveKey(k) && val !== null && val !== undefined && !counter ? REDACTED : walk(val, depth + 1);
        }
        if (keys.length > o.maxKeys) out['…'] = `[+${keys.length - o.maxKeys} more keys]`;
        return out;
      } finally {
        stack.delete(obj);
      }
    } catch {
      return '[UNREDACTABLE]';
    }
  };
  return walk(value, 0);
}
