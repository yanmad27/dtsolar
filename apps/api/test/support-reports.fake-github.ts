import { createPublicKey, createVerify, type KeyObject } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeIssue { number: number; title: string; body: string; labels: string[]; login: string; at: number }
export interface FakeComment { issue: number; body: string; at: number }
interface Fail { status: number; headers?: Record<string, string>; /** create the resource, then answer with the failure (lost response) */ afterCreate?: boolean }

/** App-mode config of the fake: JWTs are verified with `publicKey`; API calls need an installation token minted here. */
export interface FakeApp { id: string; installationId: string; slug: string; publicKey: KeyObject | string }

/** Local stand-in for the GitHub REST API (issues, comments, /user, search). Records everything; failures are scripted per route. */
export class FakeGithub {
  issues: FakeIssue[] = [];
  comments: FakeComment[] = [];
  requests: { method: string; path: string; auth: string | undefined; ua: string | undefined; version: string | undefined; accept: string | undefined }[] = [];
  login = 'dt-bot';
  /** When set, the fake behaves like GitHub with a GitHub App: /app + mint need a valid JWT, every other route needs a live installation token, /user is 403. */
  app?: FakeApp;
  mintTtlMs = 3_600_000;
  /** Prefix of minted tokens; set to something that the generic secret patterns (ghs_…) cannot match. */
  tokenPrefix = 'ghs_fake';
  /** Installation tokens issued by POST /app/installations/:id/access_tokens (token → expiry ms), and the request bodies of each mint. */
  tokens = new Map<string, number>();
  mintBodies: unknown[] = [];
  jwtClaims: { iss?: string; iat?: number; exp?: number }[] = [];
  private mintCount = 0;
  private nextNumber = 1000;
  private fails: Record<string, Fail[]> = {};
  private server = http.createServer((req, res) => void this.handle(req, res));
  url = '';

  async start(): Promise<void> {
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
  async stop(): Promise<void> { await new Promise<void>((r) => this.server.close(() => r())); }
  reset(): void { this.issues = []; this.comments = []; this.requests = []; this.fails = {}; this.app = undefined; this.tokens.clear(); this.mintBodies = []; this.jwtClaims = []; this.mintCount = 0; this.mintTtlMs = 3_600_000; this.mintDelayMs = 0; this.tokenPrefix = 'ghs_fake'; }
  mintDelayMs = 0;
  /** Makes every issued installation token fail with 401 from now on. */
  revokeTokens(): void { this.tokens.clear(); }
  /** key: 'POST issue' | 'POST comment' | 'GET search' | 'GET user' | 'GET app' | 'POST mint' */
  failNext(key: string, f: Fail, times = 1): void { this.fails[key] = [...(this.fails[key] ?? []), ...Array(times).fill(f)]; }
  seedIssue(i: Partial<FakeIssue> & { body: string }): FakeIssue {
    const issue = { number: this.nextNumber++, title: 'seed', labels: ['bug', 'from-app'], login: this.login, at: Date.now(), ...i };
    this.issues.push(issue);
    return issue;
  }
  get writes(): number[] { return [...this.issues.map((i) => i.at), ...this.comments.map((c) => c.at)].sort((a, b) => a - b); }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString('utf8');
    const url = new URL(req.url ?? '/', 'http://x');
    this.requests.push({ method: req.method ?? '', path: url.pathname, auth: req.headers.authorization, ua: req.headers['user-agent'], version: req.headers['x-github-api-version'] as string | undefined, accept: req.headers.accept });
    const send = (status: number, body: unknown, headers: Record<string, string> = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
    const take = (key: string): Fail | undefined => this.fails[key]?.shift();
    const body = raw ? JSON.parse(raw) as Record<string, unknown> : {};
    const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
    const jwtOk = (): boolean => {
      const [h, p, sig] = bearer.split('.');
      if (!this.app || !h || !p || !sig) return false;
      try {
        const v = createVerify('RSA-SHA256').update(`${h}.${p}`);
        if (!v.verify(typeof this.app.publicKey === 'string' ? createPublicKey(this.app.publicKey) : this.app.publicKey, Buffer.from(sig, 'base64url'))) return false;
        const claims = JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) as { iss?: string; iat?: number; exp?: number };
        this.jwtClaims.push(claims);
        const now = Date.now() / 1000;
        return claims.iss === this.app.id && (claims.exp ?? 0) > now && (claims.iat ?? Infinity) <= now;
      } catch { return false; }
    };
    const tokenOk = (): boolean => (this.tokens.get(bearer) ?? 0) > Date.now();
    const appMint = /^\/app\/installations\/(\d+)\/access_tokens$/.exec(url.pathname);
    if (this.app && req.method === 'POST' && appMint) {
      const f = take('POST mint'); if (f) return send(f.status, { message: 'x' }, f.headers);
      if (!jwtOk() || appMint[1] !== this.app.installationId) return send(401, { message: 'bad jwt' });
      if (this.mintDelayMs) await new Promise((r) => setTimeout(r, this.mintDelayMs));
      this.mintBodies.push(body);
      const token = `${this.tokenPrefix}${++this.mintCount}_${Math.random().toString(36).slice(2, 12)}`;
      const exp = Date.now() + this.mintTtlMs;
      this.tokens.set(token, exp);
      return send(201, { token, expires_at: new Date(exp).toISOString(), permissions: { issues: 'write' } });
    }
    if (this.app && req.method === 'GET' && url.pathname === '/app') {
      const f = take('GET app'); if (f) return send(f.status, { message: 'x' }, f.headers);
      if (!jwtOk()) return send(401, { message: 'bad jwt' });
      return send(200, { slug: this.app.slug, id: Number(this.app.id) });
    }
    if (this.app && !tokenOk()) return send(401, { message: 'Bad credentials' });
    if (req.method === 'GET' && url.pathname === '/user') {
      if (this.app) return send(403, { message: 'Resource not accessible by integration' });
      const f = take('GET user'); if (f) return send(f.status, { message: 'x' }, f.headers);
      return send(200, { login: this.login });
    }
    if (req.method === 'GET' && url.pathname === '/search/issues') {
      const f = take('GET search'); if (f) return send(f.status, { message: 'x' }, f.headers);
      const q = url.searchParams.get('q') ?? '';
      const term = /"(dt-report-[^"]+)"/.exec(q)?.[1] ?? '';
      const author = /author:(\S+)/.exec(q)?.[1];
      const authorLogin = author?.startsWith('app/') ? `${author.slice(4)}[bot]` : author;
      const items = this.issues.filter((i) => (!authorLogin || i.login === authorLogin) && i.body.replace(/[:]/g, '-').includes(term)).map((i) => ({
        number: i.number, html_url: `https://github.com/o/r/issues/${i.number}`, body: i.body, created_at: new Date(i.at).toISOString(), user: { login: i.login }, labels: i.labels.map((name) => ({ name })),
      }));
      return send(200, { total_count: items.length, items });
    }
    const issuePost = /^\/repos\/([^/]+\/[^/]+)\/issues$/.exec(url.pathname);
    if (req.method === 'POST' && issuePost) {
      const f = take('POST issue');
      if (f && !f.afterCreate) return send(f.status, { message: 'x' }, f.headers);
      const issue: FakeIssue = { number: this.nextNumber++, title: String(body.title), body: String(body.body), labels: (body.labels as string[]) ?? [], login: this.app ? `${this.app.slug}[bot]` : this.login, at: Date.now() };
      this.issues.push(issue);
      if (f) return send(f.status, { message: 'x' }, f.headers);
      return send(201, { number: issue.number, html_url: `https://github.com/${issuePost[1]}/issues/${issue.number}` });
    }
    const commentPost = /^\/repos\/[^/]+\/[^/]+\/issues\/(\d+)\/comments$/.exec(url.pathname);
    if (req.method === 'POST' && commentPost) {
      const f = take('POST comment'); if (f) return send(f.status, { message: 'x' }, f.headers);
      this.comments.push({ issue: Number(commentPost[1]), body: String(body.body), at: Date.now() });
      return send(201, { id: this.comments.length });
    }
    return send(404, { message: 'Not Found' });
  }
}
