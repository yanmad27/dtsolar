'use client';
import { X } from 'lucide-react';
import { useSiteDetail } from '@/lib/api/hooks';
import { SiteNameLink } from '@/components/siteLinks';

/** Valid `?siteId=` value (decimal id) or '' — anything else is ignored rather than sent to the API. */
export const siteIdParam = (v: string | null): string => (v && /^\d{1,20}$/.test(v) ? v : '');

/** Visible, clearable site filter: "Công trình: <tên> ✕". `name` skips the lookup when the caller already knows it. */
export function SiteFilterChip({ siteId, name, onClear }: { siteId: string; name?: string; onClear: () => void }) {
  const detail = useSiteDetail(siteId, !name);
  const label = name ?? detail.data?.name ?? `#${siteId}`;
  return (
    <div className="flex items-center gap-2" data-testid="site-filter-chip">
      <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface py-1 pl-3 pr-1 text-sm text-ink">
        Công trình: <SiteNameLink siteId={siteId} name={label} className="font-semibold text-brand-700 hover:underline" />
        <button type="button" onClick={onClear} aria-label="Xóa bộ lọc công trình" className="inline-flex size-6 items-center justify-center rounded-full text-muted hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"><X size={14} aria-hidden /></button>
      </span>
      <button type="button" onClick={onClear} className="text-sm font-medium text-brand-700 hover:underline">Xóa bộ lọc</button>
    </div>
  );
}
