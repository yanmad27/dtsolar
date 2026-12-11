import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeIssue { number: number; title: string; body: string; labels: string[]; login: string; at: number }
export interface FakeComment { issue: number; body: string; at: number }
interface Fail { status: number; headers?: Record<string, string>; /** create the resource, then answer with the failure (lost response) */ afterCreate?: boolean }

/** Local stand-in for the GitHub REST API (issues, comments, /user, search). Records everything; failures are scripted per route. */
export class FakeGithub {
  issues: FakeIssue[] = [];
  comments: FakeComment[] = [];
  requests: { method: string; path: string; auth: string | undefined; ua: string | undefined; version: string | undefined; accept: string | undefined }[] = [];
  login = 'dt-bot';
  private nextNumber = 1000;
  private fails: Record<string, Fail[]> = {};
  private server = http.createServer((req, res) => void this.handle(req, res));
  url = '';

  async start(): Promise<void> {
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
  async stop(): Promise<void> { await new Promise<void>((r) => this.server.close(() => r())); }
  reset(): void { this.issues = []; this.comments = []; this.requests = []; this.fails = {}; }
  /** key: 'POST issue' | 'POST comment' | 'GET search' | 'GET user' */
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
    if (req.method === 'GET' && url.pathname === '/user') {
      const f = take('GET user'); if (f) return send(f.status, { message: 'x' }, f.headers);
      return send(200, { login: this.login });
    }
    if (req.method === 'GET' && url.pathname === '/search/issues') {
      const f = take('GET search'); if (f) return send(f.status, { message: 'x' }, f.headers);
      const q = url.searchParams.get('q') ?? '';
      const term = /"(dt-report-[^"]+)"/.exec(q)?.[1] ?? '';
      const items = this.issues.filter((i) => i.body.replace(/[:]/g, '-').includes(term)).map((i) => ({
        number: i.number, html_url: `https://github.com/o/r/issues/${i.number}`, body: i.body, created_at: new Date(i.at).toISOString(), user: { login: i.login }, labels: i.labels.map((name) => ({ name })),
      }));
      return send(200, { total_count: items.length, items });
    }
    const issuePost = /^\/repos\/([^/]+\/[^/]+)\/issues$/.exec(url.pathname);
    if (req.method === 'POST' && issuePost) {
      const f = take('POST issue');
      if (f && !f.afterCreate) return send(f.status, { message: 'x' }, f.headers);
      const issue: FakeIssue = { number: this.nextNumber++, title: String(body.title), body: String(body.body), labels: (body.labels as string[]) ?? [], login: this.login, at: Date.now() };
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
