import { Inject, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OnGatewayInit, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import type { PermissionCode, RoleCode } from '@dt/shared';

export const REALTIME_NAMESPACE = '/realtime';
export const orgRoom = (organizationId: string): string => `org:${organizationId}`;

interface TokenPayload { sub: string; org: string; exp: number; role: RoleCode; perms: PermissionCode[] }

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
      if (typeof token !== 'string' || !token) return next(new Error('unauthorized'));
      try {
        const p = await this.jwt.verifyAsync<TokenPayload>(token);
        socket.data.user = { userId: p.sub, organizationId: p.org };
        socket.data.expMs = p.exp * 1000;
        await socket.join(orgRoom(p.org)); // tenant comes ONLY from the verified JWT
        next();
      } catch {
        next(new Error('unauthorized'));
      }
    });
    // A socket never outlives its access token: disconnect at `exp`; the client reconnects with a fresh token.
    ns.on('connection', (socket: Socket) => {
      const ms = Math.min(Math.max((socket.data.expMs as number) - Date.now(), 0), 2_147_483_647);
      const timer = setTimeout(() => socket.disconnect(true), ms);
      socket.on('disconnect', () => clearTimeout(timer));
    });
    this.log.log(`gateway ready on ${REALTIME_NAMESPACE}`);
  }
}
