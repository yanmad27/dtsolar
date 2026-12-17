import { Inject, Injectable } from '@nestjs/common';
import { APP_ENV } from '../../../config/config.module';
import type { AppEnv } from '../../../config/env';
import { AppAuth, GithubAuthProvider } from './github-auth.provider';
import { githubPathTemplate, tracedFetch } from '../../../observability/outbound';
import { GithubError } from './github.error';

export { GithubError };

const TIMEOUT_MS = 15_000;
export const GITHUB_WRITE_GAP_MS = 1000;

export interface GithubIssue { number: number; htmlUrl: string; body: string; login: string | null; labels: string[]; createdAt: Date | null }

/** Retry-After (seconds) or x-ratelimit-reset (epoch seconds) → absolute time, or undefined. */
export function rateLimitRetryAt(h: { get(n: string): string | null }, now = Date.now()): Date | undefined {
  const ra = Number(h.get('retry-after'));
  if (h.get('retry-after') && Number.isFinite(ra) && ra >= 0) return new Date(now + ra * 1000);
  const reset = Number(h.get('x-ratelimit-reset'));
  if (h.get('x-ratelimit-reset') && Number.isFinite(reset) && reset > 0) return new Date(reset * 1000);
  return undefined;
}

/**
 * Minimal GitHub REST client over fetch (no Octokit). Reads token/repo/url from the validated env on every call
 * (so a token set later is picked up). Writes (POST) are serialised ≥ GITHUB_WRITE_GAP_MS apart in this process.
 */
@Injectable()
export class GithubClient {
  /** Overridable in tests. */
  writeGapMs = GITHUB_WRITE_GAP_MS;
  private lastWriteAt = 0;
  private writeChain: Promise<unknown> = Promise.resolve();
  private loginCache?: { fp: string; login: string };
  constructor(@Inject(APP_ENV) private readonly env: AppEnv, readonly auth: GithubAuthProvider) {}

  isConfigured(): boolean { return this.auth.isConfigured(); }

  /** One App-mode 401 (expired/revoked installation token) invalidates the cache and retries once with a fresh token. */
  private async call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ status: number; json: unknown }> {
    for (let attempt = 0; ; attempt++) {
      const used: { authorization?: string; attempt: number } = { attempt };
      try {
        return await this.callOnce(method, path, body, used);
      } catch (e) {
        if (attempt === 0 && this.auth.mode === 'app' && e instanceof GithubError && e.status === 401 && e.fromApiCall) { this.auth.invalidate(used.authorization?.replace(/^Bearer /, '')); continue; }
        throw e;
      }
    }
  }

  private async callOnce(method: 'GET' | 'POST', path: string, body: unknown, used: { authorization?: string; attempt: number }): Promise<{ status: number; json: unknown }> {
    const authorization = await this.auth.getAuthHeader();
    used.authorization = authorization;
    let res: Response;
    try {
      res = await tracedFetch({ target: 'github', pathTemplate: githubPathTemplate(path), attempt: used.attempt }, `${this.env.support.githubApiUrl.replace(/\/+$/, '')}${path}`, {
        method,
        headers: {
          Authorization: authorization, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'dtsolar-support', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error',
      });
    } catch (e) {
      // Network failure / timeout: transient, status 0. Only the error name is kept (never the request).
      throw new GithubError(0, `GitHub request failed (${(e as Error).name})`);
    }
    if (res.ok) {
      const json: unknown = await res.json().catch(() => null);
      return { status: res.status, json };
    }
    const remaining = res.headers.get('x-ratelimit-remaining');
    const retryAt = rateLimitRetryAt(res.headers);
    const rateLimited = res.status === 429 || (res.status === 403 && (remaining === '0' || res.headers.get('retry-after') !== null));
    let detail = '';
    if (res.status === 422) detail = await res.json().then((j: { message?: unknown }) => String(j?.message ?? '').slice(0, 120)).catch(() => '');
    const err = new GithubError(res.status, `GitHub ${method} ${path.split('?')[0].replace(/\/\d+/g, '/:n')} → ${res.status}${detail ? ` ${detail}` : ''}`, retryAt, rateLimited);
    err.fromApiCall = true;
    throw err;
  }

  /** ≥ writeGapMs between consecutive writes (issue or comment POST), also across concurrent callers. */
  private async write(path: string, body: unknown): Promise<unknown> {
    const run = async () => {
      const wait = this.lastWriteAt + this.writeGapMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      try { return await this.call('POST', path, body); } finally { this.lastWriteAt = Date.now(); }
    };
    const p = this.writeChain.then(run, run);
    this.writeChain = p.catch(() => undefined);
    return (await p as { json: unknown }).json;
  }

  /** Login of the credential owner: `<slug>[bot]` in App mode (installation tokens cannot call /user), else GET /user. Cached. */
  async login(): Promise<string> {
    const fp = this.auth.credentialFingerprint();
    if (this.loginCache && this.loginCache.fp === fp) return this.loginCache.login;
    const bot = await this.auth.botLogin();
    if (bot) { this.loginCache = { fp, login: bot }; return bot; }
    const { json } = await this.call('GET', '/user');
    const login = (json as { login?: unknown } | null)?.login;
    if (typeof login !== 'string' || !/^[\w-]{1,100}$/.test(login)) throw new GithubError(401, 'GitHub /user returned no login');
    this.loginCache = { fp, login };
    return login;
  }

  /** Search qualifier (`author:<q>`) and the `user.login` that identifies issues we created. */
  async author(): Promise<{ qualifier: string; login: string }> {
    const cur = this.auth.current;
    if (cur instanceof AppAuth) { const slug = await cur.slugName(); return { qualifier: `app/${slug}`, login: `${slug}[bot]` }; }
    const login = await this.login();
    return { qualifier: login, login };
  }

  /** Issues whose body contains the search text; the caller verifies author/label/marker itself. */
  async searchIssues(q: string): Promise<GithubIssue[]> {
    const { json } = await this.call('GET', `/search/issues?q=${encodeURIComponent(q)}&per_page=10`);
    const items = (json as { items?: unknown[] } | null)?.items;
    if (!Array.isArray(items)) return [];
    return items.flatMap((i) => {
      const o = i as { number?: unknown; html_url?: unknown; body?: unknown; user?: { login?: unknown }; labels?: unknown[]; created_at?: unknown };
      if (typeof o.number !== 'number' || typeof o.html_url !== 'string') return [];
      const labels = Array.isArray(o.labels) ? o.labels.map((l) => (typeof l === 'string' ? l : (l as { name?: unknown })?.name)).filter((x): x is string => typeof x === 'string') : [];
      return [{ number: o.number, htmlUrl: o.html_url, body: typeof o.body === 'string' ? o.body : '', login: typeof o.user?.login === 'string' ? o.user.login : null, labels, createdAt: typeof o.created_at === 'string' && !Number.isNaN(Date.parse(o.created_at)) ? new Date(o.created_at) : null }];
    });
  }

  async createIssue(input: { title: string; body: string; labels: string[] }): Promise<{ number: number; htmlUrl: string }> {
    const json = await this.write(`/repos/${this.env.support.githubRepo}/issues`, input) as { number?: unknown; html_url?: unknown } | null;
    if (typeof json?.number !== 'number' || typeof json.html_url !== 'string') throw new GithubError(502, 'GitHub issue response malformed');
    return { number: json.number, htmlUrl: json.html_url };
  }

  async createComment(issueNumber: number, body: string): Promise<void> {
    await this.write(`/repos/${this.env.support.githubRepo}/issues/${issueNumber}/comments`, { body });
  }
}
