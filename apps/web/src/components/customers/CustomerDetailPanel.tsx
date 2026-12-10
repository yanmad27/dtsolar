'use client';
import Link from 'next/link';
import { ArrowRight, Mail, MoreHorizontal, MapPin, Phone, SquarePen, User, Zap } from 'lucide-react';
import type { CustomerDto } from '@dt/shared';
import { Menu, SidePanel, SolarPanelIcon, formatMWp, formatNumber } from '@/core';
import { CustomerIcon, StatusChip, contactDisplay } from './customerUi';

function Row({ icon, label, big, children }: { icon: React.ReactNode; label: string; big?: boolean; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[140px_minmax(0,1fr)] items-center gap-x-2 border-b border-line/60 py-2.5 text-sm last:border-0">
      <dt className="flex items-center gap-[13px] whitespace-nowrap pl-0.5 text-[12.5px] text-ink"><span aria-hidden="true" className="[&>svg]:h-4 [&>svg]:w-4">{icon}</span>{label}</dt>
      <dd className={big ? 'min-w-0 break-words text-base font-bold text-ink' : 'min-w-0 break-words text-[13px] font-medium text-ink'}>{children}</dd>
    </div>
  );
}

/** Design 04 right panel: the selected customer's summary (all fields come from the list row). */
export function CustomerDetailPanel({ customer: c, canWrite, onEdit, onDelete }: { customer: CustomerDto; canWrite: boolean; onEdit: () => void; onDelete: () => void }) {
  const contact = contactDisplay(c);
  return (
    <SidePanel
      dividerInset={16} className="[&>header]:pb-7 [&>div.overflow-y-auto]:pt-1 [&>div]:pl-3 [&>div]:pr-2"
      title={<span className="flex items-center gap-[14px]"><span className="flex h-[58px] w-[58px] shrink-0 items-center justify-center rounded-2xl bg-brand-100"><CustomerIcon c={c} solid className="h-8 w-8 shrink-0 stroke-brand-100 text-brand-700" /></span><span className="flex min-w-0 flex-col items-start gap-1.5"><span className="block text-[16.5px] font-bold truncate max-w-full" title={c.name}>{c.name}</span><span aria-hidden="true"><StatusChip s={c.status} size="chip" className="!px-3 !py-1 !text-[12.5px]" /></span></span></span>}
      actions={canWrite ? <Menu label="Thao tác khách hàng" trigger={(p) => <button type="button" {...p} aria-label="Thao tác khách hàng" className="inline-flex size-7 items-center justify-center rounded text-ink hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"><MoreHorizontal size={18} aria-hidden="true" /></button>} items={[
        { label: 'Sửa', icon: <SquarePen className="h-4 w-4" />, onSelect: onEdit },
        { label: 'Xóa', danger: true, onSelect: onDelete },
      ]} /> : undefined}
      footer={<Link href={`/customers/${c.id}`} className="flex w-full items-center justify-center gap-2 rounded-control border border-brand-600 px-3 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"><SquarePen className="h-[18px] w-[18px]" aria-hidden="true" />Xem chi tiết khách hàng <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>}
    >
      <span className="sr-only"><StatusChip s={c.status} /></span>
      <dl className="mx-1">
        <Row icon={<User />} label="Người liên hệ">
          {contact ? <><span className="font-medium">{contact}</span>{c.contactTitle && <><small className="block text-[13px] font-normal text-muted">{c.contactTitle}</small></>}</> : '—'}
        </Row>
        <Row icon={<Phone />} label="Điện thoại">{c.phone ?? '—'}</Row>
        <Row icon={<Mail />} label="Email">{c.email ? <span className="block truncate text-[11.7px]" title={c.email}>{c.email}</span> : '—'}</Row>
        <Row icon={<MapPin />} label="Khu vực">{c.province ?? '—'}</Row>
        <Row icon={<SolarPanelIcon size={20} />} label="Tổng số công trình" big>{formatNumber(c.siteCount)}</Row>
        <Row icon={<Zap />} label="Tổng công suất" big>{c.capacityMwp === null ? '—' : formatMWp(c.capacityMwp)}</Row>
      </dl>
    </SidePanel>
  );
}

