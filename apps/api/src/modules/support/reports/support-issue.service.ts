import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { redactString, type BugSummary, type ClientEvent, type LogEntryDto } from '@dt/shared';
import { APP_ENV } from '../../../config/config.module';
import type { AppEnv } from '../../../config/env';
import { runWithContext, SAFE_TRACE_ID } from '../../../core/request-context';
import { Organization } from '../../../database/entities/organization.entity';
import { SupportReport } from '../../../database/entities/support-report.entity';
import { BugSummarizer } from '../ai/bug-summarizer';
import { templateSummary } from '../ai/bug-summary';
import { GithubClient, GithubError } from './github.client';
import { markerOf, markerSearchTerm, renderIssue, type RenderedIssue } from './report-renderer';
import { utcDayStart } from './support-reports.service';
import { SupportQueue } from './support.queue';

/** Exhausted BullMQ attempt cycles (own counter, not attempt_epoch) after which the report fails. */
const MAX_EXHAUSTED_CYCLES = 3;
const EXHAUSTED_RETRY_MS = 30 * 60_000;
const STALE_MS = 15 * 60_000;
export const SWEEP_LIMIT = 20;

export interface RunInfo { jobId: string; jobName: string; attemptsMade: number; maxAttempts: number }
export type RunResult = 'created' | 'noop' | 'no-token' | 'cap' | 'rate-limited' | 'failed' | 'exhausted' | 'missing';

const nextUtcMidnight = (now = new Date()): Date => new Date(utcDayStart(now).getTime() + 86_400_000);
const parse = <T>(s: string | null, fb: T): T => { if (!s) return fb; try { return JSON.parse(s) as T; } catch { return fb; } };

/** Idempotent state machine behind the `support.create-issue` job (design c.3). Never logs the token or a response body. */
@Injectable()
export class SupportIssueService {
  private readonly log = new Logger(SupportIssueService.name);
  constructor(
    private readonly ds: DataSource,
    private readonly gh: GithubClient,
    private readonly summarizer: BugSummarizer,
    private readonly queue: SupportQueue,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  private get repo() { return this.ds.getRepository(SupportReport); }
  private patch(id: string, p: Partial<SupportReport>) { return this.repo.update({ id }, p as never); }

  /** Runs inside the report's original trace context so worker log lines carry the request's trace id. */
  async process(reportId: string, organizationId: string | undefined, run: RunInfo): Promise<RunResult> {
    const row = organizationId ? await this.repo.findOneBy({ id: reportId, organizationId }) : null;
    if (!row) return 'missing';
    return runWithContext({
      requestId: SAFE_TRACE_ID.test(row.traceId) ? row.traceId : undefined, organizationId: row.organizationId, userId: row.userId,
      sessionId: SAFE_TRACE_ID.test(row.sessionId) ? row.sessionId : undefined, jobId: run.jobId, jobName: run.jobName,
    }, () => this.run(row, run));
  }

  private async run(row: SupportReport, run: RunInfo): Promise<RunResult> {
    if (row.status === 'created') return 'noop';
    this.log.log(`support report ${row.id}: create-issue start (epoch ${row.attemptEpoch}, attempt ${run.attemptsMade + 1}/${run.maxAttempts})`);
    // Step A: summary (BugSummarizer never throws; the template is the safety net).
    const serverTrace = parse<LogEntryDto[]>(row.serverTrace, []);
    const clientEvents = parse<ClientEvent[]>(row.clientEvents, []);
    if (!row.summary) {
      const bundle = { description: row.description, route: row.route, clientEvents, serverTrace };
      let s: BugSummary;
      try { s = await this.summarizer.summarize(bundle); } catch { s = templateSummary(bundle); }
      row.summary = s as unknown as Record<string, unknown>;
      await this.patch(row.id, { summary: row.summary });
    }
    // Step B: gates.
    if (!this.gh.isConfigured()) {
      await this.patch(row.id, { status: 'pending', statusNote: 'Chờ cấu hình GitHub', nextAttemptAt: null });
      this.log.log(`support report ${row.id}: no GitHub credential, staying pending`);
      return 'no-token';
    }
    if (row.issueNumber == null && (await this.overCap(row))) {
      await this.patch(row.id, { status: 'pending', statusNote: 'Chờ hạn mức GitHub', nextAttemptAt: nextUtcMidnight() });
      this.log.log(`support report ${row.id}: GitHub daily cap reached, waiting until next UTC midnight`);
      return 'cap';
    }
    try {
      await this.patch(row.id, { status: 'creating', statusNote: null });
      const rendered = await this.render(row);
      // Step C: issue.
      if (row.issueNumber == null) {
        let issueCreatedAt = new Date();
        const found = row.attempts > 0 ? await this.findExisting(row) : null;
        if (found) { row.issueNumber = found.number; row.issueUrl = found.htmlUrl; issueCreatedAt = found.createdAt ?? issueCreatedAt; }
        else {
          row.attempts += 1;
          await this.patch(row.id, { attempts: row.attempts }); // persisted BEFORE the POST: a lost response is searched for next time
          const created = await this.gh.createIssue({ title: rendered.title, body: rendered.body, labels: this.env.support.reportLabels });
          row.issueNumber = created.number; row.issueUrl = created.htmlUrl.slice(0, 255);
        }
        await this.patch(row.id, { issueNumber: row.issueNumber, issueUrl: row.issueUrl, issueCreatedAt: issueCreatedAt, commentsTotal: rendered.comments.length });
        this.log.log(`support report ${row.id}: GitHub issue #${row.issueNumber} linked`);
      }
      // Step D: comments, resume-safe.
      for (let i = row.commentsPosted; i < rendered.comments.length; i++) {
        await this.gh.createComment(row.issueNumber, rendered.comments[i]);
        row.commentsPosted = i + 1;
        await this.patch(row.id, { commentsPosted: row.commentsPosted });
      }
      await this.patch(row.id, { status: 'created', statusNote: null, nextAttemptAt: null });
      this.log.log(`support report ${row.id}: created (issue #${row.issueNumber}, ${rendered.comments.length} comments)`);
      return 'created';
    } catch (e) {
      return this.handleError(row, e, run);
    }
  }

  private async render(row: SupportReport): Promise<RenderedIssue> {
    const org = await this.ds.getRepository(Organization).findOneBy({ id: row.organizationId });
    return renderIssue({
      reportId: String(row.id), nonce: row.markerNonce, title: row.title, description: row.description, route: row.route,
      userAgent: row.userAgent, viewport: row.viewport, sessionId: row.sessionId, traceId: row.traceId, otelTraceId: row.otelTraceId, createdAt: new Date(row.createdAt),
      orgCode: org?.code ?? '', orgId: String(row.organizationId), userId: String(row.userId), appVersion: this.env.appVersion,
      summary: (row.summary as unknown as BugSummary | null) ?? null,
      serverTrace: parse<LogEntryDto[]>(row.serverTrace, []), clientEvents: parse<ClientEvent[]>(row.clientEvents, []), secrets: this.gh.auth.redactionSecrets(),
    });
  }

  private async overCap(row: SupportReport): Promise<boolean> {
    const day = utcDayStart();
    const base = () => this.repo.createQueryBuilder('r').where('r.issue_number IS NOT NULL AND r.issue_created_at >= :d', { d: day });
    if (row.isDemo) {
      const cap = this.env.support.demoReportsPerOrgDay;
      if (cap <= 0) return true;
      if ((await base().andWhere('r.organization_id = :o', { o: row.organizationId }).getCount()) >= cap) return true;
    }
    return (await base().getCount()) >= this.env.support.githubIssuesGlobalDay;
  }

  /** A previous attempt may have created the issue and lost the response. Accept a hit only when author, label and exact marker all match. */
  private async findExisting(row: SupportReport): Promise<{ number: number; htmlUrl: string; createdAt: Date | null } | null> {
    let hits;
    try {
      const { qualifier, login } = await this.gh.author();
      const label = this.env.support.reportLabels[0];
      hits = await this.gh.searchIssues(`repo:${this.env.support.githubRepo} is:issue author:${qualifier} label:"${label}" "${markerSearchTerm(String(row.id), row.markerNonce)}" in:body`);
      const marker = markerOf(String(row.id), row.markerNonce);
      const hit = hits.find((h) => h.login === login && h.labels.includes(label) && h.body.includes(marker));
      return hit ? { number: hit.number, htmlUrl: hit.htmlUrl, createdAt: hit.createdAt } : null;
    } catch (e) {
      if (e instanceof GithubError && e.status === 422) return null; // search rejected the query: proceed, a rare duplicate is tolerated
      throw e;
    }
  }

  private async handleError(row: SupportReport, e: unknown, run: RunInfo): Promise<RunResult> {
    const gh = e instanceof GithubError ? e : null;
    let msg = redactString(e instanceof Error ? e.message : 'error');
    for (const secret of this.gh.auth.redactionSecrets()) msg = msg.split(secret).join('[REDACTED]');
    msg = msg.slice(0, 200);
    const fingerprint = this.gh.auth.credentialFingerprint();
    if (gh?.rateLimited) {
      const at = gh.retryAt && gh.retryAt.getTime() > Date.now() ? gh.retryAt : new Date(Date.now() + 60_000);
      await this.patch(row.id, { status: 'pending', statusNote: 'Chờ GitHub (giới hạn tốc độ)', nextAttemptAt: at });
      this.log.warn(`support report ${row.id}: GitHub rate limit, retry at ${at.toISOString()}`);
      return 'rate-limited';
    }
    if (gh && [401, 403, 404, 410].includes(gh.status)) {
      await this.patch(row.id, { status: 'failed', statusNote: `GitHub từ chối (${gh.status})`, tokenFp: fingerprint });
      this.log.warn(`support report ${row.id}: ${msg}; failed until the token changes`);
      return 'failed';
    }
    if (gh && gh.status >= 400 && gh.status < 500) { // 422 and other client errors: the content, not the token
      await this.patch(row.id, { status: 'failed', statusNote: `GitHub từ chối (${gh.status})`.slice(0, 255) });
      this.log.warn(`support report ${row.id}: ${msg}`);
      return 'failed';
    }
    // 5xx / network / unexpected: let BullMQ back off, except on the last attempt.
    if (run.attemptsMade + 1 >= run.maxAttempts) {
      if (row.exhaustedCycles + 1 >= MAX_EXHAUSTED_CYCLES) {
        await this.patch(row.id, { status: 'failed', exhaustedCycles: row.exhaustedCycles + 1, statusNote: 'GitHub tạm thời không phản hồi', tokenFp: fingerprint });
        return 'failed';
      }
      await this.patch(row.id, { status: 'pending', exhaustedCycles: row.exhaustedCycles + 1, statusNote: 'GitHub tạm thời lỗi, sẽ thử lại', nextAttemptAt: new Date(Date.now() + EXHAUSTED_RETRY_MS) });
      this.log.warn(`support report ${row.id}: ${msg}; attempts exhausted, deferred 30 min`);
      return 'exhausted';
    }
    this.log.warn(`support report ${row.id}: ${msg}; will retry`);
    throw new Error(msg);
  }

  /** Repeatable job: re-enqueue eligible reports with a bumped attempt_epoch (new jobId, so a kept failed job never blocks). */
  async sweep(now = new Date()): Promise<{ enqueued: number }> {
    if (!this.gh.isConfigured()) return { enqueued: 0 };
    const fp = this.gh.auth.credentialFingerprint();
    const rows = await this.repo.createQueryBuilder('r')
      .where(`(r.status = 'pending' AND ((r.next_attempt_at IS NULL AND r.created_at < :young) OR r.next_attempt_at <= :now))
        OR (r.status = 'failed' AND r.token_fp IS NOT NULL AND r.token_fp <> :fp)
        OR (r.status IN ('creating','queued') AND r.updated_at < :stale)`, { now, young: new Date(now.getTime() - 60_000), fp, stale: new Date(now.getTime() - STALE_MS) })
      .orderBy('r.id', 'ASC').take(SWEEP_LIMIT).getMany();
    let enqueued = 0;
    for (const r of rows) {
      const res = await this.repo.createQueryBuilder().update(SupportReport)
        .set({ attemptEpoch: () => 'attempt_epoch + 1', exhaustedCycles: () => "CASE WHEN status = 'failed' THEN 0 ELSE exhausted_cycles END", status: 'queued', statusNote: null, nextAttemptAt: null, tokenFp: null })
        .where('id = :id AND attempt_epoch = :e', { id: r.id, e: r.attemptEpoch }).execute();
      if (!res.affected) continue;
      try {
        await runWithContext({ requestId: SAFE_TRACE_ID.test(r.traceId) ? r.traceId : undefined, userId: r.userId, organizationId: r.organizationId, sessionId: SAFE_TRACE_ID.test(r.sessionId) ? r.sessionId : undefined },
          () => this.queue.enqueueCreateIssue(r.organizationId, String(r.id), r.attemptEpoch + 1));
        enqueued++;
      } catch {
        await this.patch(r.id, { status: 'pending' }); // Redis hiccup: stays eligible
      }
    }
    return { enqueued };
  }
}
