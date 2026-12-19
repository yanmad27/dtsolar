import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** Public, unlisted weekly progress reports: content lives in `content/weekly-reports/<week>.json` (build-time, no API). */
import { WEEK_RE } from './report-week';
export { WEEK_RE };
export const CONTENT_DIR = path.join(process.cwd(), 'content', 'weekly-reports');
export const PUBLIC_DIR = path.join(process.cwd(), 'public');

export interface Kpi { value: string; label: string }
export type Block =
  | { type: 'paragraph'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'timeline'; days: { date: string; label: string; chips: string[]; empty?: boolean }[] }
  | { type: 'cards'; cards: { title: string; tag?: string; items: string[] }[] }
  | { type: 'figure'; src: string; alt: string; caption: string; width: number; height: number }
  | { type: 'kpis'; items: Kpi[] }
  | { type: 'note'; text: string };
export interface Section { id: string; title: string; intro?: string; blocks: Block[] }
export interface WeeklyReport {
  week: string; title: string; weekLabel: string; coverage: string; publishedAt: string;
  summary: { headline: string; done: string[]; remaining: string[]; kpis: Kpi[] };
  sections: Section[];
}

export const isValidWeek = (w: string): boolean => WEEK_RE.test(w);

type Obj = Record<string, unknown>;
const fail = (where: string, msg: string): never => { throw new Error(`Invalid weekly report ${where}: ${msg}`); };
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (o: Obj, k: string, at: string): string => (typeof o[k] === 'string' && (o[k] as string).trim() ? (o[k] as string) : fail(at, `"${k}" must be a non-empty string`));
const optStr = (o: Obj, k: string, at: string): string | undefined => (o[k] === undefined ? undefined : str(o, k, at));
const strs = (v: unknown, at: string): string[] => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : fail(at, 'must be an array of strings'));
const arr = (o: Obj, k: string, at: string): Obj[] => (Array.isArray(o[k]) && (o[k] as unknown[]).every(isObj) ? (o[k] as Obj[]) : fail(at, `"${k}" must be an array of objects`));
const num = (o: Obj, k: string, at: string): number => (typeof o[k] === 'number' && Number.isInteger(o[k]) && (o[k] as number) > 0 ? (o[k] as number) : fail(at, `"${k}" must be a positive integer`));
const kpis = (o: Obj, k: string, at: string): Kpi[] => arr(o, k, at).map((x, i) => ({ value: str(x, 'value', `${at}.${k}[${i}]`), label: str(x, 'label', `${at}.${k}[${i}]`) }));

/** Only files under /weekly-reports/<week>/ (no traversal, no scheme, no query). */
export function isSafeImageSrc(src: string, week: string): boolean {
  const prefix = `/weekly-reports/${week}/`;
  const rest = src.slice(prefix.length);
  return src.startsWith(prefix) && /^[A-Za-z0-9._-]+$/.test(rest) && !rest.startsWith('.');
}

function block(b: Obj, week: string, at: string): Block {
  const t = b['type'];
  switch (t) {
    case 'paragraph': case 'note': return { type: t, text: str(b, 'text', at) };
    case 'list': return { type: 'list', items: strs(b['items'], `${at}.items`) };
    case 'kpis': return { type: 'kpis', items: kpis(b, 'items', at) };
    case 'timeline': return { type: 'timeline', days: arr(b, 'days', at).map((d, i) => {
      const p = `${at}.days[${i}]`;
      if (d['empty'] !== undefined && typeof d['empty'] !== 'boolean') fail(p, '"empty" must be boolean');
      return { date: str(d, 'date', p), label: str(d, 'label', p), chips: strs(d['chips'], `${p}.chips`), ...(d['empty'] ? { empty: true } : {}) };
    }) };
    case 'cards': return { type: 'cards', cards: arr(b, 'cards', at).map((c, i) => {
      const p = `${at}.cards[${i}]`;
      const tag = optStr(c, 'tag', p);
      return { title: str(c, 'title', p), ...(tag ? { tag } : {}), items: strs(c['items'], `${p}.items`) };
    }) };
    case 'figure': {
      const src = str(b, 'src', at);
      if (!isSafeImageSrc(src, week)) fail(at, `figure src must be /weekly-reports/${week}/<file>, got "${src}"`);
      return { type: 'figure', src, alt: str(b, 'alt', at), caption: str(b, 'caption', at), width: num(b, 'width', at), height: num(b, 'height', at) };
    }
    default: return fail(at, `unknown block type ${JSON.stringify(t)}`);
  }
}

/** Throws a descriptive Error on any contract violation (fails the build rather than rendering half a page). */
export function validateReport(raw: unknown, fileWeek: string): WeeklyReport {
  const at = fileWeek;
  if (!isObj(raw)) return fail(at, 'root must be an object');
  const week = str(raw, 'week', at);
  if (!isValidWeek(week)) fail(at, `week "${week}" does not match YYYY-Www`);
  if (week !== fileWeek) fail(at, `week "${week}" must equal the file name`);
  const publishedAt = str(raw, 'publishedAt', at);
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(publishedAt)) fail(at, 'publishedAt must be dd/MM/yyyy');
  const s = raw['summary'];
  if (!isObj(s)) return fail(at, '"summary" must be an object');
  const ids = new Set<string>();
  const sections = arr(raw, 'sections', at).map((sec, i) => {
    const p = `${at}.sections[${i}]`;
    const id = str(sec, 'id', p);
    if (!/^[a-z0-9-]+$/.test(id) || ids.has(id)) fail(p, `id "${id}" must be unique kebab-case`);
    ids.add(id);
    const intro = optStr(sec, 'intro', p);
    return { id, title: str(sec, 'title', p), ...(intro ? { intro } : {}), blocks: arr(sec, 'blocks', p).map((b, j) => block(b, week, `${p}.blocks[${j}]`)) };
  });
  return {
    week, title: str(raw, 'title', at), weekLabel: str(raw, 'weekLabel', at), coverage: str(raw, 'coverage', at), publishedAt,
    summary: { headline: str(s, 'headline', `${at}.summary`), done: strs(s['done'], `${at}.summary.done`), remaining: strs(s['remaining'], `${at}.summary.remaining`), kpis: kpis(s, 'kpis', `${at}.summary`) },
    sections,
  };
}

/** Weeks present on disk, sorted. Every file is validated, so a broken file fails the build. */
export function listWeeks(dir: string = CONTENT_DIR, publicDir: string = PUBLIC_DIR): string[] {
  if (!existsSync(dir)) return [];
  const weeks = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
  for (const w of weeks) if (!isValidWeek(w)) throw new Error(`Invalid weekly report file name "${w}.json": expected YYYY-Www`);
  weeks.sort();
  for (const w of weeks) loadWeeklyReport(w, dir, publicDir);
  return weeks;
}

/** null for a malformed or unknown week; throws if the file exists but is invalid. */
export function loadWeeklyReport(week: string, dir: string = CONTENT_DIR, publicDir: string = PUBLIC_DIR): WeeklyReport | null {
  if (!isValidWeek(week)) return null;
  const file = path.join(dir, `${week}.json`);
  if (!existsSync(file)) return null;
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new Error(`Invalid weekly report ${week}: not valid JSON (${(e as Error).message})`); }
  const report = validateReport(raw, week);
  for (const sec of report.sections) for (const b of sec.blocks) {
    if (b.type === 'figure' && !existsSync(path.join(publicDir, b.src))) throw new Error(`Invalid weekly report ${week}: figure file missing: public${b.src}`);
  }
  return report;
}
