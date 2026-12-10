import { Building2, Factory, Home, Snowflake, Sprout } from 'lucide-react';
import { CUSTOMER_STATUS_LABELS, CUSTOMER_TYPE_LABELS, type CustomerDto, type CustomerStatus, type CustomerType } from '@dt/shared';
import { Badge, cn } from '@/core';

const Dot = ({ hollow }: { hollow?: boolean }) => <span aria-hidden="true" className={cn('inline-block h-2.5 w-2.5 rounded-full', hollow ? 'border-[1.5px] border-sev-medium' : 'bg-brand-600')} />;

export function StatusChip({ s, size = 'sm', className }: { s: CustomerStatus; size?: 'sm' | 'chip'; className?: string }) {
  return (
    <Badge size={size} className={className} dark tone={s === 'active' ? 'success' : 'warning'} icon={s === 'active' ? <Dot /> : <Dot hollow />}>
      {CUSTOMER_STATUS_LABELS[s]}
    </Badge>
  );
}

export function TypeBadge({ t }: { t: CustomerType }) {
  return <Badge size="sm" dark tone={t === 'doanh_nghiep' ? 'info' : 'success'}>{CUSTOMER_TYPE_LABELS[t]}</Badge>;
}

/** Row glyph (design 04): derived from the customer's type and name, purely decorative. */
export function CustomerIcon({ c, className = 'h-4 w-4 shrink-0 text-brand-600', solid }: { c: Pick<CustomerDto, 'name' | 'type'>; className?: string; solid?: boolean }) {
  const n = c.name.toLowerCase();
  const Icon = /kho lạnh/.test(n) ? Snowflake : c.type === 'ho_gia_dinh' ? Home : c.type === 'ho_san_xuat' ? Sprout : /nhà máy/.test(n) ? Factory : Building2;
  // Snowflake/Sprout are open stroke paths: filling them and stroking white leaves dashed fragments, so they get a bold stroke instead.
  const open = Icon === Snowflake || Icon === Sprout;
  return <Icon className={cn(className, solid && (open ? '!stroke-current' : 'fill-current stroke-white'))} strokeWidth={solid && open ? 2.75 : undefined} aria-hidden="true" />;
}

/** "Anh Nguyễn Văn Minh": salutation + contact name; null without a contact name. */
export function contactDisplay(c: Pick<CustomerDto, 'contactName' | 'contactSalutation'>): string | null {
  return c.contactName ? [c.contactSalutation, c.contactName].filter(Boolean).join(' ') : null;
}

/** DataTable sort state → API `sort` param. */
export const sortParam = (s: { key: string; dir: 'asc' | 'desc' } | null): string | undefined => (s ? `${s.key}:${s.dir}` : undefined);
