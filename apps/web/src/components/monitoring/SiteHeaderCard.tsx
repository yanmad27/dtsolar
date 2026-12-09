'use client';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Link2, LayoutGrid, MapPin, Package, Zap } from 'lucide-react';
import { CONNECTOR_VENDOR_LABELS, type ConnectorVendor } from '@dt/shared';
import { Badge, Card, LinkButton, Menu, formatMWp, formatNumber } from '@/core';

export interface SiteHeaderInfo { id: string; name: string; province: string | null; connectorVendor: string | null }

const chip = 'inline-flex items-center gap-2 rounded-control border border-line bg-surface px-3 py-1.5 text-sm text-ink';

/** Design-06 header: back arrow, panel icon + bold name, province / capacity / vendor / connection chips and a kebab menu. */
export function SiteHeaderCard({ site, capacityKwp, connected, generating }: { site: SiteHeaderInfo; capacityKwp: number; connected: boolean; generating?: boolean }) {
  const router = useRouter();
  const base = `/sites/${site.id}/monitoring`;
  return (
    <Card className="!py-3">
      <div className="flex flex-wrap items-center gap-3">
        <LinkButton href="/monitoring" variant="ghost" size="sm" aria-label="Về danh sách giám sát"><ArrowLeft size={20} /></LinkButton>
        <h2 className="flex items-center gap-2 text-xl font-bold text-ink"><LayoutGrid size={24} className="text-brand-600" aria-hidden />{site.name}</h2>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          {site.province && <span className={chip}><MapPin size={16} className="text-brand-600" aria-hidden />{site.province}, Việt Nam</span>}
          <span className={chip}><Zap size={16} className="text-brand-600" aria-hidden />{capacityKwp >= 1000 ? formatMWp(capacityKwp / 1000) : `${formatNumber(capacityKwp, 2)} kWp`}</span>
          {site.connectorVendor && <span className={chip}><Package size={16} className="text-muted" aria-hidden />Inverter: {(CONNECTOR_VENDOR_LABELS[site.connectorVendor as ConnectorVendor] ?? site.connectorVendor).split(' ')[0]}</span>}
          <span className={`inline-flex items-center gap-2 rounded-control border px-3 py-1.5 text-sm font-semibold ${connected ? 'border-brand-100 bg-brand-50 text-brand-700' : 'border-sev-high-bg bg-red-50 text-sev-high'}`}><Link2 size={16} aria-hidden />{connected ? 'Đang kết nối' : 'Mất kết nối'}</span>
          {generating && <Badge tone="info" aria-live="polite">Đang tạo dữ liệu…</Badge>}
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
