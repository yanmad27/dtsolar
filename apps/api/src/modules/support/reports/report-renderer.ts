import type { BugSummary, ClientEvent, LogEntryDto } from '@dt/shared';
import { fenceCode, isOtelTraceId, neutralizeText, redactString } from '@dt/shared';
import { cleanText } from '../ai/bug-summary';

export const ISSUE_BODY_MAX = 15_000;
export const COMMENT_MAX = 60_000;
export const COMMENTS_MAX = 12;
const SERVER_COMMENTS_MAX = 9;
const CLIENT_COMMENTS_MAX = 3;
const CHUNK_TEXT_MAX = COMMENT_MAX - 1500; // headroom for <details>, summary and the fence lines
const ID_RE = /^[\w.:-]{1,64}$/;

export interface RenderInput {
  reportId: string;
  nonce: string;
  title: string;
  description: string;
  route: string;
  userAgent: string;
  viewport: string;
  sessionId: string;
  /** Request id (X-Request-Id) of the POST that created the report. */
  traceId: string;
  /** OTel trace id of that POST (32 hex); null/absent for old reports or when observability was off. */
  otelTraceId?: string | null;
  createdAt: Date;
  orgCode: string;
  orgId: string;
  userId: string;
  appVersion: string;
  summary: BugSummary | null;
  serverTrace: LogEntryDto[];
  clientEvents: ClientEvent[];
  /** Secret values (the GitHub token) that must never appear in the output. */
  secrets?: string[];
}
export interface RenderedIssue { title: string; body: string; comments: string[] }

export const markerOf = (reportId: string, nonce: string): string => `<!-- dt-report:${reportId}:${nonce} -->`;
/** Text searched for in GitHub's issue search (word-ish tokens only; the verifier still checks the exact marker). */
export const markerSearchTerm = (reportId: string, nonce: string): string => `dt-report-${reportId}-${nonce}`;

const scrubWith = (secrets: string[]) => (s: string): string => {
  let out = s;
  for (const sec of secrets) if (sec.length >= 6) out = out.split(sec).join('[REDACTED]');
  return out;
};

/** Untrusted free text → one safe line: redacted (PII), neutralised (mentions, #n, HTML comments, fences), escaped, truncated. */
/** `#12` would autolink to repo issue 12; a zero-width space after '#' keeps the id readable without the cross-reference. */
const ref = (id: string): string => `#\u200b${id}`;
const line = (s: unknown, max: number): string => cleanText(String(s ?? ''), max);
/** Untrusted multi-line text for a fence: redacted + neutralised, newlines kept. */
const block = (s: string, max: number): string => neutralizeText(redactString(s, { pii: true, maxLen: max * 2 })).slice(0, max);
/**
 * Issue titles are plain text on GitHub: no Markdown escaping. Undo the `\\` escapes cleanText adds (the AI summary title arrives
 * pre-escaped), then redact + neutralise (mentions, #n, HTML comments) and collapse control chars/newlines.
 */
const titleText = (s: unknown, max: number): string => {
  const flat = String(s ?? '').replace(/\\([<>|`[\]\\])/g, '$1').replace(/\p{Cc}|\u200b/gu, ' ').replace(/\s+/g, ' ').trim();
  const safe = neutralizeText(redactString(flat, { pii: true, maxLen: max * 2 })).replace(/\s+/g, ' ').trim();
  return safe.length > max ? `${safe.slice(0, max - 1)}…` : safe;
};
const cell = (s: unknown, max: number): string => line(s, max).replace(/\|/g, '\\|');
const safeId = (s: string | null | undefined): string => (s && ID_RE.test(s) ? s : '');
const fmtTs = (iso: string | number): string => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '?' : d.toISOString().replace('T', ' ').replace('Z', ''); };
export const OTEL_IDS_MAX = 10;
const REQ_QUERY_MAX = 5;
const TRACE_URL_MAX = 3;
const WINDOW_BEFORE_MS = 60 * 60_000;
const WINDOW_AFTER_MS = 10 * 60_000;
const WINDOW_MAX_BACK_MS = 6 * 60 * 60_000;

/**
 * Validated 32-hex ids, de-duplicated, server-derived first (failed rows first), then ids seen only in client net events
 * (unverified: any browser can claim any id). The cap applies to both together, server ids first.
 */
export function collectOtelIds(i: Pick<RenderInput, 'otelTraceId' | 'serverTrace' | 'clientEvents'>): { server: string[]; client: string[] } {
  const net = i.clientEvents.flatMap((e) => (e.type === 'net' ? [e] : []));
  const serverIds = [...i.serverTrace.filter(isFailed), ...i.serverTrace].map((r) => r.otelTraceId);
  const clientIds = [...net.filter((e) => e.status >= 400 || !e.status || e.error), ...net].map((e) => e.otelTraceId);
  const server: string[] = []; const client: string[] = [];
  for (const id of serverIds) if (isOtelTraceId(id) && id !== i.otelTraceId && !server.includes(id) && server.length < OTEL_IDS_MAX) server.push(id);
  for (const id of clientIds) if (isOtelTraceId(id) && id !== i.otelTraceId && !server.includes(id) && !client.includes(id) && server.length + client.length < OTEL_IDS_MAX) client.push(id);
  return { server, client };
}

/** Copy-paste lookup block built ONLY from validated ids (request ids by ID_RE, trace ids by isOtelTraceId); no hosts, ports or user text. */
export function lookupBlock(i: RenderInput, requestIds: string[], otelIds: string[], clientOtelIds: string[] = []): string {
  const reqs = requestIds.filter((t) => ID_RE.test(t)).slice(0, REQ_QUERY_MAX);
  const traces = otelIds.filter(isOtelTraceId);
  const clientTraces = clientOtelIds.filter((t) => isOtelTraceId(t) && !traces.includes(t));
  if (!reqs.length && !traces.length && !clientTraces.length) return '';
  // Window: oldest server line −1h .. report +10m, never further back than report −6h. Invalid report time → no window, no trace URLs.
  const created = i.createdAt.getTime();
  const validTime = Number.isFinite(created);
  const olds = i.serverTrace.map((r) => Date.parse(r.ts)).filter(Number.isFinite);
  const start = validTime ? Math.max(Math.min(created, ...olds) - WINDOW_BEFORE_MS, created - WINDOW_MAX_BACK_MS) : 0;
  const end = validTime ? created + WINDOW_AFTER_MS : 0;
  const iso = (ms: number): string => new Date(ms).toISOString();
  const jaeger = (t: string): string => `/select/jaeger/api/traces/${t}?start=${start * 1000}&end=${end * 1000}`;
  const lines = [
    ...(validTime ? [`# Cửa sổ thời gian: ${iso(start)} → ${iso(end)} (UTC)`] : []),
    '# VictoriaLogs (LogsQL)',
    ...reqs.map((r) => `request.id:"${r}"`),
    ...(traces.length ? [`traceId:in(${traces.map((t) => `"${t}"`).join(',')})`, `{service="dtsolar-api"} traceId:${traces[0]}`] : []),
    ...(clientTraces.length ? ['# Từ trình duyệt (chưa xác minh)', `traceId:in(${clientTraces.map((t) => `"${t}"`).join(',')})`] : []),
    ...(validTime && traces.length ? ['# VictoriaTraces (Jaeger API)', ...traces.slice(0, TRACE_URL_MAX).map(jaeger)] : []),
    ...(validTime && clientTraces.length && traces.length < TRACE_URL_MAX ? ['# VictoriaTraces — từ trình duyệt (chưa xác minh)', ...clientTraces.slice(0, TRACE_URL_MAX - traces.length).map(jaeger)] : []),
  ];
  return [
    '## Tra cứu (cho người bảo trì)',
    'Chạy các truy vấn dưới đây trong VictoriaLogs / VictoriaTraces (cách truy cập: mục "Tracing a problem" trong `docs/deploy.md`). Nhật ký có thể trễ 10–20 giây; dịch vụ: `dtsolar-api`, `dtsolar-worker`, `dtsolar-web`.',
    fenceCode(lines.join('\n')),
    '_Lưu ý: tác vụ tạo issue có thể chạy trong một trace khác nếu bộ quét thử lại; trace của yêu cầu gửi báo cáo là giá trị "OTel trace (báo cáo)"._',
  ].join('\n\n');
}

const isFailed = (r: LogEntryDto): boolean => r.level === 'error' || (r.status ?? 0) >= 400;

export function serverLine(r: LogEntryDto): string {
  const where = [r.method, r.path].filter(Boolean).join(' ');
  return neutralizeText(redactString(
    `${fmtTs(r.ts)} ${r.level.toUpperCase()} ${where}${r.status != null ? ` ${r.status}` : ''}${safeId(r.traceId) ? ` trace=${r.traceId}` : ''} ${(r.message ?? '').replace(/\s+/g, ' ')}`.trim(),
    { pii: true, maxLen: 800 })).slice(0, 400);
}

export function clientLine(e: ClientEvent): string {
  const t = fmtTs(e.t);
  let body: string;
  switch (e.type) {
    case 'console': body = `console.${e.level} ${e.msg}`; break;
    case 'error': case 'rejection': body = `${e.type} ${e.msg}${e.stack ? ` | ${e.stack.split('\n')[0]}` : ''}`; break;
    case 'net': body = `${e.method} ${e.path} → ${e.status || e.error || 'ERR'} ${e.ms}ms${safeId(e.traceId) ? ` trace=${e.traceId}` : ''}`; break;
    case 'route': body = `route ${e.path}`; break;
    case 'click': body = `click ${e.target}`; break;
    case 'mouse': body = `mouse ${e.x},${e.y} (${e.moves})`; break;
    default: body = 'event';
  }
  return neutralizeText(redactString(`${t} ${body}`.replace(/\s+/g, ' '), { pii: true, maxLen: 800 })).slice(0, 400);
}

/** Packs lines from the END (newest first) into ≤ maxChunks chunks of ≤ CHUNK_TEXT_MAX chars; returns the chunks oldest-first and how many lines were cut. */
export function chunkLines(lines: string[], maxChunks: number): { chunks: string[]; cut: number } {
  const chunks: string[][] = [];
  let cur: string[] = []; let size = 0; let used = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i].length > CHUNK_TEXT_MAX ? lines[i].slice(0, CHUNK_TEXT_MAX) : lines[i];
    if (size + l.length + 1 > CHUNK_TEXT_MAX && cur.length) {
      chunks.push(cur); cur = []; size = 0;
      if (chunks.length >= maxChunks) return { chunks: chunks.map((c) => c.reverse().join('\n')).reverse(), cut: lines.length - used };
    }
    cur.push(l); size += l.length + 1; used++;
  }
  if (cur.length) chunks.push(cur);
  return { chunks: chunks.map((c) => c.reverse().join('\n')).reverse(), cut: 0 };
}

function commentsOf(label: string, lines: string[], maxChunks: number, reportId: string): string[] {
  if (!lines.length) return [];
  const { chunks, cut } = chunkLines(lines, maxChunks);
  return chunks.map((text, i) => {
    const note = i === 0 && cut > 0 ? `_Đã cắt ${cut} dòng cũ; bản đầy đủ lưu trong báo cáo ${ref(reportId)}._\n\n` : '';
    return `<details><summary>${label} (${i + 1}/${chunks.length})</summary>\n\n${note}${fenceCode(text)}\n\n</details>`;
  });
}

function summaryMd(s: BugSummary): string {
  const steps = s.steps.map((x, i) => `${i + 1}. ${line(x, 200)}`).join('\n');
  return [
    `- **Tiêu đề:** ${line(s.title, 120)}`,
    `- **Các bước:**\n${steps || '_(không có)_'}`,
    `- **Mong đợi:** ${line(s.expected, 300)}`,
    `- **Thực tế:** ${line(s.actual, 300)}`,
    `- **Khu vực nghi ngờ:** ${line(s.suspectedArea, 300)}`,
    `- **Mức độ:** ${['cao', 'trung_binh', 'thap'].includes(s.severity) ? s.severity : 'thap'}`,
    `- **Nguồn:** ${s.source === 'ai' ? 'AI' : 'mẫu'}`,
  ].join('\n');
}

export function renderIssue(i: RenderInput): RenderedIssue {
  const scrub = scrubWith(i.secrets ?? []);
  const failed = i.serverTrace.filter(isFailed);
  const failedIds = [...new Set(failed.map((r) => safeId(r.traceId)).filter(Boolean))].slice(0, 10);
  const otherIds = [...new Set(i.serverTrace.map((r) => safeId(r.traceId)).filter((t) => t && !failedIds.includes(t)))].slice(0, 10 - failedIds.length);
  const { server: otelIds, client: clientOtelIds } = collectOtelIds(i);
  const reportOtel = isOtelTraceId(i.otelTraceId) ? i.otelTraceId : '';
  const traceIds = [...failedIds, ...otherIds, ...(safeId(i.traceId) && ![...failedIds, ...otherIds].includes(i.traceId) ? [i.traceId] : [])].slice(0, 12);

  const titleSrc = i.summary?.title || i.title || i.description.replace(/\s+/g, ' ').slice(0, 70);
  const title = `[App] ${titleText(titleSrc, 105)}`.slice(0, 120);

  const buildBody = (timelineLines: number, errorRows: number, descMax = 4000): string => {
    const errors = failed.slice(-errorRows).map((r) =>
      `| ${cell(fmtTs(r.ts), 30)} | ${cell([r.method, r.path].filter(Boolean).join(' '), 80)} | ${r.status ?? ''} | ${safeId(r.traceId) ? `\`${r.traceId}\`` : ''} | ${cell(r.message, 200)} |`);
    const timeline = i.clientEvents.slice(0, timelineLines).map(clientLine);
    const parts = [
      `## Báo cáo ${ref(i.reportId)} từ người dùng`,
      fenceCode(block(i.description, descMax)),
      i.summary ? `## Tóm tắt\n${summaryMd(i.summary)}` : '',
      `## Bối cảnh\n| | |\n|---|---|\n` + [
        ['Tổ chức', `${cell(i.orgCode, 50)} (id ${cell(i.orgId, 20)})`], ['Người dùng (id)', cell(i.userId, 20)], ['Màn hình', cell(i.route, 120)],
        ['Phiên bản', cell(i.appVersion, 40)], ['Trình duyệt', cell(i.userAgent, 200)], ['Viewport', cell(i.viewport, 20)],
        ['Session', safeId(i.sessionId) ? `\`${i.sessionId}\`` : ''], ['Thời gian', cell(fmtTs(i.createdAt.getTime()), 30)],
        ['Mã theo dõi', traceIds.map((t) => `\`${t}\``).join(' ')],
        ['OTel trace (báo cáo)', reportOtel ? `\`${reportOtel}\`` : ''],
        ['OTel trace (yêu cầu liên quan)', otelIds.map((t) => `\`${t}\``).join(' ')],
        ['OTel trace (trình duyệt, chưa xác minh)', clientOtelIds.map((t) => `\`${t}\``).join(' ')],
      ].filter(([k, v]) => v || !k.startsWith('OTel trace')).map(([k, v]) => `| ${k} | ${v} |`).join('\n'),
      lookupBlock(i, traceIds, [...(reportOtel ? [reportOtel] : []), ...otelIds], clientOtelIds),
      errors.length ? `## Lỗi nổi bật\n| Thời gian | Yêu cầu | Mã | Mã theo dõi | Nội dung |\n|---|---|---|---|---|\n${errors.join('\n')}` : '',
      timeline.length ? `<details><summary>Dòng thời gian trình duyệt (${timeline.length} dòng đầu)</summary>\n\n${fenceCode(timeline.join('\n'))}\n\n</details>` : '',
      `_Nhật ký đầy đủ nằm trong các bình luận bên dưới và được lưu trong ứng dụng (báo cáo ${ref(i.reportId)})._`,
    ].filter(Boolean);
    return parts.join('\n\n');
  };
  let body = buildBody(150, 10);
  if (body.length > ISSUE_BODY_MAX) body = buildBody(40, 5);
  if (body.length > ISSUE_BODY_MAX) body = buildBody(0, 3);
  if (body.length > ISSUE_BODY_MAX) body = buildBody(0, 3, 1500);
  body = `${scrub(body)}\n\n${markerOf(i.reportId, i.nonce)}`;

  const server = commentsOf('Nhật ký máy chủ', i.serverTrace.map(serverLine), SERVER_COMMENTS_MAX, i.reportId);
  const client = commentsOf('Dòng thời gian trình duyệt', i.clientEvents.map(clientLine), CLIENT_COMMENTS_MAX, i.reportId);
  const comments = [...server, ...client].slice(0, COMMENTS_MAX).map((c) => scrub(c).slice(0, COMMENT_MAX));
  return { title: scrub(title), body, comments };
}
