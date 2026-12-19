'use client';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Link2, MapPin, Package, Zap } from 'lucide-react';
import { PermissionCode, type ConnectorVendor, type SiteConnectionStatus } from '@dt/shared';
import { Badge, Can, Card, SolarPanelIcon, LinkButton, Menu, formatMWp, formatNumber } from '@/core';
import { SiteNameLink, projectHref, siteAlertsHref } from '@/components/siteLinks';
import { vendorShort } from './format';

export interface SiteHeaderInfo { id: string; name: string; province: string | null; connectorVendor: string | null }

const CONNECTION: Record<SiteConnectionStatus, { label: string; cls: string }> = {
  da_ket_noi: { label: 'Đang kết nối', cls: 'border-brand-100 bg-brand-50 text-brand-700' },
  chua_ket_noi: { label: 'Chưa kết nối', cls: 'border-line bg-slate-50 text-muted' },
  mat_ket_noi: { label: 'Mất kết nối', cls: 'border-sev-high-bg bg-red-50 text-sev-high' },
};
export function ConnectionChip({ status }: { status: SiteConnectionStatus }) {
  const c = CONNECTION[status];
  return <span className={`inline-flex items-center gap-2 rounded-control border px-3 py-1.5 text-sm font-semibold ${c.cls}`}><Link2 size={16} aria-hidden />{c.label}</span>;
}

const chip = 'inline-flex items-center gap-2 rounded-control border border-line bg-surface px-3 py-1.5 text-sm text-ink';

/** Design-06 header: back arrow, panel icon + bold name, province / capacity / vendor / connection chips and a kebab menu. */
export function SiteHeaderCard({ site, capacityKwp, vendors, connection, generating }: { site: SiteHeaderInfo; capacityKwp: number; vendors?: ConnectorVendor[]; connection?: SiteConnectionStatus | null; generating?: boolean }) {
  const router = useRouter();
  const base = `/sites/${site.id}/monitoring`;
  const shown = vendors?.length ? vendors : site.connectorVendor ? [site.connectorVendor] : [];
  return (
    <Card className="!py-3">
      <div className="flex flex-wrap items-center gap-3">
        <LinkButton href="/monitoring" variant="ghost" size="sm" aria-label="Về danh sách giám sát"><ArrowLeft size={20} /></LinkButton>
        <h2 className="flex items-center gap-2 text-2xl font-bold text-ink"><span className="text-brand-600"><SolarPanelIcon size={30} /></span><SiteNameLink siteId={site.id} name={site.name} className="hover:underline" /></h2>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          {site.province && <span className={chip}><MapPin size={16} className="text-brand-600" aria-hidden />{site.province}, Việt Nam</span>}
          <span className={chip}><Zap size={16} className="text-brand-600" aria-hidden />{capacityKwp >= 1000 ? formatMWp(capacityKwp / 1000) : `${formatNumber(capacityKwp, 2)} kWp`}</span>
          {shown.length > 0 && <span className={chip}><Package size={16} className="text-muted" aria-hidden />Inverter: {shown.map(vendorShort).join(', ')}</span>}
          {connection && <ConnectionChip status={connection} />}
          {generating && <Badge tone="info" aria-live="polite">Đang tạo dữ liệu…</Badge>}
          <LinkButton href={projectHref(site.id)} variant="secondary" size="sm">Xem công trình</LinkButton>
          <Can permission={PermissionCode.ALERTS_READ}><LinkButton href={siteAlertsHref(site.id)} variant="secondary" size="sm">Cảnh báo</LinkButton></Can>
          <Menu label="Thao tác công trình" items={[
            { label: 'Xem tất cả sự kiện', onSelect: () => router.push(`${base}/events`) },
            { label: 'Danh sách thiết bị', onSelect: () => router.push(`${base}/devices`) },
            { label: 'Về danh sách giám sát', onSelect: () => router.push('/monitoring') },
          ]} />
        </div>
      </div>
    </Card>
  );
}
