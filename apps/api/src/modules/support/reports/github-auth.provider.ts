import { createHash, createSign } from 'node:crypto';
import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { APP_ENV } from '../../../config/config.module';
import type { AppEnv, GithubAppEnv } from '../../../config/env';
import { githubPathTemplate, tracedFetch } from '../../../observability/outbound';
import { GithubError } from './github.error';

const TIMEOUT_MS = 15_000;
/** Installation tokens live 1 h; mint a new one when less than this remains. */
export const REFRESH_MARGIN_MS = 5 * 60_000;
const b64url = (b: Buffer | string): string => Buffer.from(b).toString('base64url');
const fp = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 8);

/** Signs the 9-minute App JWT (RS256). iat is backdated 60 s against clock drift. Hand-rolled: @octokit/auth-app v8 is ESM-only, the API is CommonJS. */
export function signAppJwt(appId: string, privateKeyPem: string, nowMs = Date.now()): string {
  const now = Math.floor(nowMs / 1000);
  const data = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: appId }))}`;
  return `${data}.${b64url(createSign('RSA-SHA256').update(data).sign(privateKeyPem))}`;
}

export interface GithubAuth {
  readonly mode: 'app' | 'pat';
  isConfigured(): boolean;
  /** Value of the Authorization header. May mint a token. */
  getAuthHeader(): Promise<string>;
  /** Drop any cached token (after a 401). */
  invalidate(usedToken?: string): void;
  /** Stable across token refreshes; changes only when the credential itself changes. */
  credentialFingerprint(): string;
  /** `<slug>[bot]` in App mode; undefined in PAT mode (use GET /user). */
  botLogin(): Promise<string | undefined>;
  /** Every credential-bearing string that must never reach a log, a rendered issue or an error. */
  redactionSecrets(): string[];
}

export class PatAuth implements GithubAuth {
  readonly mode = 'pat' as const;
  constructor(private readonly token: string | undefined) {}
  isConfigured(): boolean { return !!this.token; }
  async getAuthHeader(): Promise<string> {
    if (!this.token) throw new GithubError(401, 'GitHub token is not configured');
    return `Bearer ${this.token}`;
  }
  invalidate(): void { /* static credential */ }
  // Same formula as before App mode existed, so existing token_fp rows stay comparable.
  credentialFingerprint(): string { return fp(this.token ?? ''); }
  async botLogin(): Promise<undefined> { return undefined; }
  redactionSecrets(): string[] { return this.token ? [this.token] : []; }
}

export class AppAuth implements GithubAuth {
  readonly mode = 'app' as const;
  /** Overridable in tests. */
  clock: () => number = Date.now;
  mints = 0;
  private cached?: { token: string; expiresAt: number };
  private previousToken?: string;
  private minting?: Promise<string>;
  private lastJwt?: string;
  private slug?: string;
  private slugPending?: Promise<string>;
  constructor(private readonly app: GithubAppEnv, private readonly apiUrl: string, private readonly repoName: string) {}

  isConfigured(): boolean { return true; }
  /** Includes a hash of the key: rotating or fixing a rejected key changes it, so credential-rejected rows are retried. Stable across hourly tokens; never exposes the key. */
  credentialFingerprint(): string { return fp(`app:${this.app.appId}:${this.app.installationId}:${createHash('sha256').update(this.app.privateKeyPem).digest('hex')}`); }
  /** Drops the cache only if it still holds the token that was rejected (a concurrent caller may already have re-minted). */
  invalidate(usedToken?: string): void {
    if (!this.cached || (usedToken !== undefined && this.cached.token !== usedToken)) return;
    this.previousToken = this.cached.token;
    this.cached = undefined;
  }
  redactionSecrets(): string[] {
    const pemLines = this.app.privateKeyPem.split(/\r?\n/).filter((l) => l.length >= 32 && !l.startsWith('-----')); // a single leaked key line is as bad as the whole key
    return [this.cached?.token, this.previousToken, this.lastJwt, this.app.privateKeyPem, this.app.privateKeyPem.trim(), this.app.privateKeyBase64, ...pemLines].filter((s): s is string => !!s);
  }
  async getAuthHeader(): Promise<string> { return `Bearer ${await this.installationToken()}`; }

  async botLogin(): Promise<string> { return `${await this.slugName()}[bot]`; }
  /** App slug without the `[bot]` suffix (for the `author:app/<slug>` search qualifier). Cached. */
  async slugName(): Promise<string> {
    if (this.slug) return this.slug;
    this.slugPending ??= this.fetchSlug().then((s) => { this.slug = s; return s; }).finally(() => { this.slugPending = undefined; });
    return this.slugPending;
  }

  private installationToken(): Promise<string> {
    const c = this.cached;
    if (c && c.expiresAt - this.clock() > REFRESH_MARGIN_MS) return Promise.resolve(c.token);
    this.minting ??= this.mint().finally(() => { this.minting = undefined; });
    return this.minting;
  }

  private async api(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
    const label = `GitHub ${method} ${path.replace(/\/\d+/g, '/:n')}`;
    this.lastJwt = signAppJwt(this.app.appId, this.app.privateKeyPem);
    let res: Response;
    try {
      res = await tracedFetch({ target: 'github:app', pathTemplate: githubPathTemplate(path) }, `${this.apiUrl.replace(/\/+$/, '')}${path}`, {
        method,
        headers: { Authorization: `Bearer ${this.lastJwt}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'dtsolar-support', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error',
      });
    } catch (e) {
      throw new GithubError(0, `${label} failed (${(e as Error).name})`);
    }
    if (!res.ok) throw new GithubError(res.status, `${label} → ${res.status}`);
    return res.json().catch(() => null);
  }

  private async mint(): Promise<string> {
    this.mints++;
    const json = await this.api('POST', `/app/installations/${this.app.installationId}/access_tokens`, { repositories: [this.repoName], permissions: { issues: 'write' } }) as { token?: unknown; expires_at?: unknown } | null;
    const expiresAt = typeof json?.expires_at === 'string' ? Date.parse(json.expires_at) : NaN;
    if (typeof json?.token !== 'string' || !json.token || Number.isNaN(expiresAt)) throw new GithubError(502, 'GitHub installation token response malformed');
    if (this.cached) this.previousToken = this.cached.token;
    this.cached = { token: json.token, expiresAt };
    return json.token;
  }

  private async fetchSlug(): Promise<string> {
    const slug = ((await this.api('GET', '/app')) as { slug?: unknown } | null)?.slug;
    if (typeof slug !== 'string' || !/^[\w-]{1,100}$/.test(slug)) throw new GithubError(502, 'GitHub /app returned no slug');
    return slug;
  }
}

/**
 * Picks the credential from the validated env on every call (tests and ops may change it at runtime):
 * valid GitHub App config → AppAuth (one instance, with its token cache, while the config is unchanged), else the PAT.
 */
@Injectable()
export class GithubAuthProvider implements GithubAuth, OnModuleInit {
  private readonly log = new Logger('GithubAuth');
  private appAuth?: { src: GithubAppEnv; repo: string; url: string; auth: AppAuth };
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  /** Logs the active mode once; a rejected App config is named by variable only. */
  onModuleInit(): void {
    const s = this.env.support;
    if (s.githubAppProblem) this.log.warn(`${s.githubAppProblem}; ignoring GitHub App mode`);
    this.log.log(`GitHub auth mode: ${s.githubApp ? 'app' : s.githubToken ? 'pat' : 'none'}`);
  }

  get current(): AppAuth | PatAuth {
    const s = this.env.support;
    if (!s.githubApp) return new PatAuth(s.githubToken);
    const repo = s.githubRepo.split('/')[1];
    if (!this.appAuth || this.appAuth.src !== s.githubApp || this.appAuth.repo !== repo || this.appAuth.url !== s.githubApiUrl) {
      this.appAuth = { src: s.githubApp, repo, url: s.githubApiUrl, auth: new AppAuth(s.githubApp, s.githubApiUrl, repo) };
    }
    return this.appAuth.auth;
  }
  get mode(): 'app' | 'pat' { return this.current.mode; }
  isConfigured(): boolean { return this.current.isConfigured(); }
  getAuthHeader(): Promise<string> { return this.current.getAuthHeader(); }
  invalidate(usedToken?: string): void { this.current.invalidate(usedToken); }
  credentialFingerprint(): string { return this.current.credentialFingerprint(); }
  botLogin(): Promise<string | undefined> { return this.current.botLogin(); }
  redactionSecrets(): string[] { return this.current.redactionSecrets(); }
}
