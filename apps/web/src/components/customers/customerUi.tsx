import { Building2, Clock, Factory, Home, Snowflake, Sprout } from 'lucide-react';
import { CUSTOMER_STATUS_LABELS, CUSTOMER_TYPE_LABELS, type CustomerDto, type CustomerStatus, type CustomerType } from '@dt/shared';
import { Badge } from '@/core';

export function StatusChip({ s }: { s: CustomerStatus }) {
  return (
    <Badge size="sm" tone={s === 'active' ? 'success' : 'warning'}>
      {s === 'active' ? '●' : <Clock className="mr-0.5 inline h-3 w-3" aria-hidden="true" />} {CUSTOMER_STATUS_LABELS[s]}
    </Badge>
  );
}

export function TypeBadge({ t }: { t: CustomerType }) {
  return <Badge size="sm" tone={t === 'doanh_nghiep' ? 'info' : 'success'}>{CUSTOMER_TYPE_LABELS[t]}</Badge>;
}

/** Row glyph (design 04): derived from the customer's type and name, purely decorative. */
export function CustomerIcon({ c, className = 'h-4 w-4 shrink-0 text-brand-600' }: { c: Pick<CustomerDto, 'name' | 'type'>; className?: string }) {
  const n = c.name.toLowerCase();
  const Icon = /kho lạnh/.test(n) ? Snowflake : c.type === 'ho_gia_dinh' ? Home : c.type === 'ho_san_xuat' ? Sprout : /nhà máy/.test(n) ? Factory : Building2;
  return <Icon className={className} aria-hidden="true" />;
}

/** "Anh Nguyễn Văn Minh": salutation + contact name; null without a contact name. */
export function contactDisplay(c: Pick<CustomerDto, 'contactName' | 'contactSalutation'>): string | null {
  return c.contactName ? [c.contactSalutation, c.contactName].filter(Boolean).join(' ') : null;
}

/** DataTable sort state → API `sort` param. */
export const sortParam = (s: { key: string; dir: 'asc' | 'desc' } | null): string | undefined => (s ? `${s.key}:${s.dir}` : undefined);
