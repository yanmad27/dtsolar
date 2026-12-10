'use client';
import Link from 'next/link';
import { ArrowRight, Mail, MapPin, Phone, SquarePen, User, Zap } from 'lucide-react';
import type { CustomerDto } from '@dt/shared';
import { Menu, SidePanel, SolarPanelIcon, formatMWp, formatNumber } from '@/core';
import { CustomerIcon, StatusChip, contactDisplay } from './customerUi';

function Row({ icon, label, big, children }: { icon: React.ReactNode; label: string; big?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line/60 py-2.5 text-sm last:border-0">
      <dt className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-muted"><span aria-hidden="true" className="[&>svg]:h-4 [&>svg]:w-4">{icon}</span>{label}</dt>
      <dd className={big ? 'text-right text-lg font-bold text-ink' : 'text-right font-semibold text-ink'}>{children}</dd>
    </div>
  );
}

/** Design 04 right panel: the selected customer's summary (all fields come from the list row). */
export function CustomerDetailPanel({ customer: c, canWrite, onEdit, onDelete }: { customer: CustomerDto; canWrite: boolean; onEdit: () => void; onDelete: () => void }) {
  const contact = contactDisplay(c);
  return (
    <SidePanel
      title={<span className="flex items-center gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-100"><CustomerIcon c={c} className="h-6 w-6 shrink-0 text-brand-700" /></span><span className="whitespace-nowrap">{c.name}</span></span>}
      chips={<StatusChip s={c.status} />}
      actions={canWrite ? <Menu label="Thao tác khách hàng" items={[
        { label: 'Sửa', icon: <SquarePen className="h-4 w-4" />, onSelect: onEdit },
        { label: 'Xóa', danger: true, onSelect: onDelete },
      ]} /> : undefined}
      footer={<Link href={`/customers/${c.id}`} className="flex w-full items-center justify-center gap-2 rounded-control border border-brand-600 px-3 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"><SquarePen className="h-[18px] w-[18px]" aria-hidden="true" />Xem chi tiết khách hàng <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>}
    >
      <dl>
        <Row icon={<User />} label="Người liên hệ">
          {contact ? <><span className="whitespace-nowrap font-bold">{contact}</span>{c.contactTitle && <><small className="block font-normal text-muted">{c.contactTitle}</small></>}</> : '—'}
        </Row>
        <Row icon={<Phone />} label="Điện thoại">{c.phone ?? '—'}</Row>
        <Row icon={<Mail />} label="Email">{c.email ?? '—'}</Row>
        <Row icon={<MapPin />} label="Khu vực">{c.province ?? '—'}</Row>
        <Row icon={<SolarPanelIcon size={20} />} label="Tổng số công trình" big>{formatNumber(c.siteCount)}</Row>
        <Row icon={<Zap />} label="Tổng công suất" big>{c.capacityMwp === null ? '—' : formatMWp(c.capacityMwp)}</Row>
      </dl>
    </SidePanel>
  );
}

