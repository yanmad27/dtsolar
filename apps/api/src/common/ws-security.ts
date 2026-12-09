import { applyDecorators, Injectable, OnModuleInit, UseGuards } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { DiscoveryService } from '@nestjs/core';
import { GATEWAY_METADATA, MESSAGE_MAPPING_METADATA } from '@nestjs/websockets/constants';
import { JwtAuthGuard, PermissionsGuard, TenantGuard } from './guards';

const REQUIRED = [JwtAuthGuard, TenantGuard, PermissionsGuard];

/**
 * Put on every `@WebSocketGateway` class that has `@SubscribeMessage` handlers. Nest does NOT apply the global
 * (APP_GUARD) HTTP guards to gateways, so this attaches the same chain: JWT (from the handshake) → tenant → permissions.
 * Each handler then needs `@RequirePermissions(...)` or `@AuthOnly()` (default-deny, like HTTP).
 */
export const SecureGateway = () => applyDecorators(UseGuards(...REQUIRED));

/** Boot-time check: a gateway with message handlers but without @SecureGateway() would be wide open, so refuse to start. */
@Injectable()
export class GatewayGuardCheck implements OnModuleInit {
  constructor(private readonly discovery: DiscoveryService) {}
  onModuleInit() {
    for (const w of this.discovery.getProviders()) {
      const cls = w.metatype as (new () => object) | null;
      if (!cls || !Reflect.getMetadata(GATEWAY_METADATA, cls)) continue;
      const proto = cls.prototype as Record<string, unknown>;
      const hasHandlers = Object.getOwnPropertyNames(proto).some((k) => k !== 'constructor' && typeof proto[k] === 'function' && Reflect.hasMetadata(MESSAGE_MAPPING_METADATA, proto[k] as object));
      if (!hasHandlers) continue;
      const guards: unknown[] = Reflect.getMetadata(GUARDS_METADATA, cls) ?? [];
      if (!REQUIRED.every((g) => guards.includes(g))) {
        throw new Error(`${cls.name} has @SubscribeMessage handlers but is not decorated with @SecureGateway() (JWT + tenant + permission guards)`);
      }
    }
  }
}
