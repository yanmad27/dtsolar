import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { DataSource } from 'typeorm';
import Redis from 'ioredis';
import type { AuthUser } from '../../common/decorators';
import { APP_ENV } from '../../config/config.module';
import type { AppEnv } from '../../config/env';
import { redisOptions } from '../../config/redis';
import { appError } from '../../core/errors';
import { lockOwned } from '../../database/lock-owned';
import { SitePermission } from '@dt/shared';
import { Site } from '../../database/entities/site.entity';
import { User } from '../../database/entities/user.entity';
import { VendorConnection } from '../../database/entities/vendor-connection.entity';
import { CredentialVault } from './credential-vault';
import { IntegrationsService } from './integrations.service';
import { objectOf, vendorForm } from './vendor-http';
import { solaxHost } from './solax-api';
import { DEMO_OAUTH_DISABLED_MESSAGE, DEMO_OAUTH_DONE_MESSAGE, isFlaggedDemoOrg, isSolaxOauthDisabled } from './demo-allowance';

export const SOLAX_STATE_TTL_S = 600;
export const SOLAX_PARAM_MAX = 512;
const STATE_RE = /^[A-Za-z0-9_-]{43}$/;
/** Fixed, non-secret failure reasons: the only thing the callback ever reports to the browser. */
export type SolaxOauthReason = 'invalid_request' | 'invalid_state' | 'denied' | 'connection_busy' | 'connection_unavailable' | 'oauth_completed' | 'oauth_disabled' | 'exchange_failed' | 'unavailable';
interface StatePayload { orgId: string; siteId: string; connectionId: string; userId: string }

class CallbackFailure extends Error { constructor(readonly reason: SolaxOauthReason) { super(reason); } }

/**
 * SolaX OAuth2 authorization_code flow. `code`, `state`, tokens and vendor error bodies are never logged, thrown or
 * returned: failures collapse to a fixed `reason` enum and the redirect target is always built server-side.
 */
@Injectable()
export class SolaxOauthService implements OnModuleDestroy {
  private readonly log = new Logger(SolaxOauthService.name);
  private conn?: Promise<Redis>;
  constructor(@Inject(APP_ENV) private readonly env: AppEnv, private readonly ds: DataSource, private readonly vault: CredentialVault, private readonly integrations: IntegrationsService) {}

  private client(): Promise<Redis> {
    if (!this.conn) {
      const r = new Redis({ ...redisOptions(this.env.redis), lazyConnect: true, maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 2000, retryStrategy: () => null });
      r.on('error', () => undefined);
      const p: Promise<Redis> = r.connect().then(() => r, (e: unknown) => { r.disconnect(); if (this.conn === p) this.conn = undefined; throw e; });
      const drop = (): void => { if (this.conn === p) this.conn = undefined; };
      r.on('close', drop); r.on('end', drop);
      this.conn = p;
    }
    return this.conn;
  }
  /** Only a hash of the state is a Redis key, so a Redis key dump never reveals a usable state. */
  private key(state: string): string { return [this.env.queuePrefix, 'solax', 'oauth', 'state', createHash('sha256').update(state).digest('hex')].join(':'); }

  async authorize(u: AuthUser, id: string): Promise<{ authorizeUrl: string }> {
    const c = await this.integrations.owned(u.organizationId, id, true);
    if (await isSolaxOauthDisabled(this.ds, u.organizationId)) throw appError('CONFLICT', DEMO_OAUTH_DISABLED_MESSAGE);
    if (c.vendor !== 'solax' || c.mode !== 'native') throw appError('VALIDATION', 'Chỉ kết nối SolaX trực tiếp mới dùng ủy quyền OAuth');
    if (!c.enabled) throw appError('VALIDATION', 'Kết nối SolaX đang tạm dừng');
    if (!c.encryptedCredentials) throw appError('CONFLICT', 'Kết nối chưa có thông tin xác thực');
    const opened = this.vault.open(c.encryptedCredentials, u.organizationId, c.siteId);
    // The single real connection of a flagged demo org (public login) may sign in with SolaX exactly once: afterwards no one can re-bind it to another account.
    if (opened.refreshToken && (await isFlaggedDemoOrg(this.ds, u.organizationId))) throw appError('CONFLICT', DEMO_OAUTH_DONE_MESSAGE);
    const clientId = opened.clientId;
    if (!clientId) throw appError('CONFLICT', 'Kết nối thiếu Client ID');
    const host = this.host(c); // validated before any Redis write: a bad region leaves no orphan state
    const state = randomBytes(32).toString('base64url');
    const payload: StatePayload = { orgId: u.organizationId, siteId: c.siteId, connectionId: c.id, userId: u.userId };
    try { await (await this.client()).set(this.key(state), JSON.stringify(payload), 'EX', SOLAX_STATE_TTL_S); }
    catch { throw appError('CONFLICT', 'Dịch vụ tạm thời không khả dụng, vui lòng thử lại'); }
    const q = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: this.env.solaxRedirectUri, scope: 'all', state, lang: 'en_US' });
    return { authorizeUrl: `${host}/openapi/auth/oauth/authorize?${q.toString()}` };
  }

  /** Own-property lookup only: a region such as `__proto__` or `constructor` must not resolve. */
  private host(c: VendorConnection): string {
    try { return solaxHost(c.config); } catch { throw appError('VALIDATION', 'Máy chủ SolaX phải là eu, cn hoặc in'); }
  }

  /** Returns the relative web path to redirect to. Never throws; never echoes request values. */
  async callback(code: unknown, state: unknown, denied = false): Promise<string> {
    try { return await this.exchange(code, state, denied); }
    catch (e) {
      const reason = e instanceof CallbackFailure ? e.reason : 'unavailable';
      this.log.warn(`solax oauth callback rejected: ${reason}`);
      return `/settings?solax=error&reason=${reason}`;
    }
  }

  /** The user who started the flow must still be an active member of the org with connection-write rights. */
  private async stillAuthorized(p: StatePayload): Promise<boolean> {
    try {
      if (typeof p?.orgId !== 'string' || typeof p.userId !== 'string') return false;
      const u = await this.ds.getRepository(User).findOne({ where: { id: p.userId, organizationId: p.orgId }, relations: { role: true } });
      return !!u && u.isActive && !!u.role && u.role.permissions.includes(SitePermission.WRITE);
    } catch { return false; }
  }

  private async exchange(code: unknown, state: unknown, denied: boolean): Promise<string> {
    if (typeof state !== 'string' || !state || state.length > SOLAX_PARAM_MAX) throw new CallbackFailure('invalid_request');
    if (!denied && (typeof code !== 'string' || !code || code.length > SOLAX_PARAM_MAX)) throw new CallbackFailure('invalid_request');
    if (!STATE_RE.test(state)) throw new CallbackFailure('invalid_state');
    let raw: string | null;
    try { raw = await (await this.client()).getdel(this.key(state)); } catch { throw new CallbackFailure('unavailable'); }
    if (!raw) throw new CallbackFailure('invalid_state');
    // A denied/errored authorization still consumed the state above, so it cannot be replayed.
    if (denied) throw new CallbackFailure('denied');
    if (typeof code !== 'string') throw new CallbackFailure('invalid_request');
    let p: StatePayload;
    try { p = JSON.parse(raw) as StatePayload; } catch { throw new CallbackFailure('invalid_state'); }
    // Off-switch re-checked before anything is exchanged: a state minted while the switch was on cannot be redeemed after it is turned off.
    if (typeof p?.orgId !== 'string') throw new CallbackFailure('invalid_state');
    if (await isSolaxOauthDisabled(this.ds, p.orgId)) throw new CallbackFailure('oauth_disabled');
    if (!(await this.stillAuthorized(p))) throw new CallbackFailure('invalid_state');

    let conn: VendorConnection;
    let creds: Record<string, string>;
    try {
      conn = await this.integrations.owned(p.orgId, p.connectionId, true);
      if (conn.siteId !== p.siteId || conn.vendor !== 'solax' || conn.mode !== 'native' || !conn.encryptedCredentials) throw new Error('unusable');
      creds = this.vault.open(conn.encryptedCredentials, p.orgId, conn.siteId);
      if (!creds.clientId || !creds.clientSecret) throw new Error('unusable');
    } catch { throw new CallbackFailure('connection_unavailable'); }
    if (creds.refreshToken && (await isFlaggedDemoOrg(this.ds, p.orgId))) throw new CallbackFailure('oauth_completed'); // do not spend the code
    // Do not spend the single-use code while a sync holds the lease: the post-exchange write would be refused anyway.
    if (conn.leaseId && conn.lockedUntil && conn.lockedUntil > new Date()) throw new CallbackFailure('connection_busy');

    let tokens: Record<string, string>;
    try {
      const res = await vendorForm(`${this.host(conn)}/openapi/auth/oauth/token`, '/openapi/auth/oauth/token', { client_id: creds.clientId, client_secret: creds.clientSecret, grant_type: 'authorization_code', code, redirect_uri: this.env.solaxRedirectUri });
      const r = objectOf(res.result);
      const ttl = Number(r.expires_in);
      if (Number(res.code) !== 0 || typeof r.access_token !== 'string' || typeof r.refresh_token !== 'string' || !r.access_token || !r.refresh_token
        || r.access_token.length > 2048 || r.refresh_token.length > 2048 || !Number.isFinite(ttl) || ttl <= 0) throw new Error('bad response');
      tokens = { accessToken: r.access_token, refreshToken: r.refresh_token, accessTokenExpiresAt: new Date(Date.now() + ttl * 1000).toISOString() };
    } catch { throw new CallbackFailure('exchange_failed'); }

    try {
      await this.ds.transaction(async (m) => {
        await lockOwned(m, Site, conn.siteId, p.orgId, 'Không tìm thấy công trình');
        const row = await lockOwned(m, VendorConnection, conn.id, p.orgId, 'Không tìm thấy kết nối');
        if (row.leaseId && row.lockedUntil && row.lockedUntil > new Date()) throw new CallbackFailure('connection_busy');
        if (await isSolaxOauthDisabled(m, p.orgId)) throw new CallbackFailure('oauth_disabled');
        // Re-read inside the lock so a credential edit made during the exchange is not overwritten.
        const fresh = await m.getRepository(VendorConnection).createQueryBuilder('c').addSelect('c.encryptedCredentials').where('c.id = :id AND c.organization_id = :org', { id: conn.id, org: p.orgId }).getOne();
        const current = fresh?.encryptedCredentials ? this.vault.open(fresh.encryptedCredentials, p.orgId, conn.siteId) : null;
        if (!current || current.clientId !== creds.clientId || current.clientSecret !== creds.clientSecret) throw new Error('changed');
        // Re-checked under the row lock: two concurrent callbacks cannot both bind a flagged demo org's connection.
        if (current.refreshToken && (await isFlaggedDemoOrg(m, p.orgId))) throw new CallbackFailure('oauth_completed');
        await m.update(VendorConnection, { id: conn.id, organizationId: p.orgId }, { encryptedCredentials: this.vault.seal({ ...Object.fromEntries(Object.entries(current).filter(([k]) => k !== 'refreshFailed')), ...tokens }, p.orgId, conn.siteId), status: row.enabled ? 'pending' : 'paused', statusMessage: null, updatedBy: p.userId });
      });
    } catch (e) { throw e instanceof CallbackFailure ? e : new CallbackFailure('connection_unavailable'); }
    return `/sites/${conn.siteId}/monitoring?solax=connected`;
  }

  async onModuleDestroy(): Promise<void> { await this.conn?.then((r) => r.quit(), () => undefined).catch(() => undefined); }
}
