'use client';
import { CUSTOMER_ACTIVITY_LABELS, CustomerActivityPermission, CustomerPermission, type SiteLifecycleStage } from '@dt/shared';
import { Badge, Card, formatVnInstant, usePermission } from '@/core';
import { useCustomerJourney } from '@/lib/api/hooks';
import { QuickActivity } from './QuickActivity';

/** Hub card "Hoạt động": inline logging for this site + its 5 latest activities (list needs customers:read). */
export function SiteActivityCard({ customerId, siteId, stage }: { customerId: string; siteId: string; stage?: SiteLifecycleStage | null }) {
  const canRead = usePermission(CustomerPermission.READ);
  const canWrite = usePermission(CustomerActivityPermission.WRITE);
  const journey = useCustomerJourney(canRead ? customerId : null);
  const latest = (journey.data?.events ?? []).filter((e) => e.kind === 'activity' && e.siteId === siteId).slice(-5).reverse();
  if (!canRead && !canWrite) return null;
  return (
    <Card title="Hoạt động">
      <div className="space-y-3">
        <QuickActivity customerId={customerId} siteId={siteId} stage={stage} />
        {latest.length > 0 && (
          <ul className="space-y-1.5 border-t border-line pt-3" aria-label="Hoạt động gần đây">
            {latest.map((e) => (
              <li key={e.key} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-xs text-muted">{formatVnInstant(new Date(e.occurredAt))}</span>
                {e.meta.activityType && <Badge tone="neutral" size="sm">{CUSTOMER_ACTIVITY_LABELS[e.meta.activityType]}</Badge>}
                {e.detail && <span className="text-ink/80">{e.detail}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
