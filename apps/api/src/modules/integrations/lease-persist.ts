import { DataSource, MoreThan } from 'typeorm';
import { VendorConnection } from '../../database/entities/vendor-connection.entity';
import type { CredentialVault } from './credential-vault';
import { VendorError } from './vendor-http';

/**
 * Persist callback for native adapters: re-seals credentials (cached tokens) only while this sync still holds an unexpired
 * lease (same guard as ingest). `opened` is the in-memory credential object and is updated with each patch.
 */
export function leaseGuardedPersist(ds: DataSource, vault: CredentialVault, org: string, id: string, siteId: string, leaseId: string, opened: Record<string, string>) {
  return async (patch: Record<string, string>): Promise<void> => {
    const next = { ...opened, ...patch };
    const r = await ds.getRepository(VendorConnection).update({ id, organizationId: org, leaseId, lockedUntil: MoreThan(new Date()) }, { encryptedCredentials: vault.seal(next, org, siteId) });
    if (!r.affected) throw new VendorError('Phiên đồng bộ đã hết hạn');
    Object.assign(opened, patch);
  };
}
