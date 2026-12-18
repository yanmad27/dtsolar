import { Inject, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OnGatewayInit, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { randomUUID } from 'node:crypto';
import type { Namespace, Socket } from 'socket.io';
import { runWithContext, type RequestContext } from '../core/request-context';
import type { AuthUser } from '../common/decorators';
import { isAccessTokenPayload, type AccessTokenPayload } from '../common/access-token';

export const REALTIME_NAMESPACE = '/realtime';
export const orgRoom = (organizationId: string): string => `org:${organizationId}`;

/** socket.io namespace /realtime. Handshake auth: `io(url + '/realtime', { auth: { token: <access JWT> } })`. */
@WebSocketGateway({ namespace: REALTIME_NAMESPACE })
export class RealtimeGateway implements OnGatewayInit {
  private readonly log = new Logger('Realtime');
  @WebSocketServer() server: Namespace;
  constructor(@Inject(JwtService) private readonly jwt: JwtService) {}

  afterInit(ns: Namespace) {
    // Middleware runs before the connection is established: bad/missing token → connect_error, never connected.
    ns.use(async (socket: Socket, next) => {
      const token = (socket.handshake.auth as { token?: unknown } | undefined)?.token;
      // Logged inside its own context (fresh request id); never the token, only the reason.
      const deny = (reason: string) => { runWithContext({ requestId: randomUUID() }, () => this.log.warn(`socket auth failed: ${reason}`)); next(new Error('unauthorized')); };
      if (typeof token !== 'string' || !token) return deny('missing token');
      try {
        const p = await this.jwt.verifyAsync<AccessTokenPayload>(token);
        // Only a real access token opens a socket: a JWT lacking the access claims must never join an `org:undefined` room.
        if (!isAccessTokenPayload(p)) return deny('not an access token');
        // Same shape as request.user: guards and @CurrentUser() read it for @SubscribeMessage handlers.
        socket.data.user = { userId: p.sub, organizationId: p.org, organizationCode: p.orgCode ?? '', isDemo: p.demo === true, role: p.role, permissions: p.perms } satisfies AuthUser;
        socket.data.expMs = p.exp * 1000;
        await socket.join(orgRoom(p.org)); // tenant comes ONLY from the verified JWT
        next();
      } catch {
        deny('invalid or expired token');
      }
    });
    // A socket never outlives its access token: disconnect at `exp`; the client reconnects with a fresh token.
    ns.on('connection', (socket: Socket) => {
      const ms = Math.min(Math.max((socket.data.expMs as number) - Date.now(), 0), 2_147_483_647);
      const timer = setTimeout(() => socket.disconnect(true), ms);
      const user = socket.data.user as AuthUser;
      const ctx = (): RequestContext => ({ requestId: randomUUID(), organizationId: user.organizationId, userId: user.userId });
      const f = { socketId: socket.id };
      runWithContext(ctx(), () => this.log.log('socket connected', f));
      // Every @SubscribeMessage handler runs inside its own context (new request id, org/user from the verified token).
      socket.use((packet, next) => runWithContext(ctx(), () => { this.log.log('socket event', { ...f, event: typeof packet[0] === 'string' ? packet[0].slice(0, 64) : undefined }); next(); }));
      socket.on('disconnect', (reason) => {
        clearTimeout(timer);
        runWithContext(ctx(), () => this.log.log(`socket disconnected (${reason})`, f));
      });
    });
    this.log.log(`gateway ready on ${REALTIME_NAMESPACE}`);
  }
}
