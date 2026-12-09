import { CONNECTOR_VENDOR_LABELS, type ConnectorVendor } from '@dt/shared';
import { Badge } from '@/core';

/** Every vendor of a site as info badges ("—" when none). A single-vendor site renders exactly one badge as before. */
export function VendorBadges({ vendors }: { vendors: ConnectorVendor[] | undefined }) {
  if (!vendors?.length) return <>—</>;
  return <span className="inline-flex flex-wrap gap-1">{vendors.map((v) => <Badge key={v} tone="info">{CONNECTOR_VENDOR_LABELS[v]}</Badge>)}</span>;
}
