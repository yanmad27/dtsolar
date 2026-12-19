import Link from 'next/link';
import type { ReactNode } from 'react';

/** Single source of the site-to-site navigation hrefs. The công trình page takes the SITE id. */
export const projectHref = (siteId: string): string => `/projects/${siteId}`;
export const siteMonitoringHref = (siteId: string): string => `/sites/${siteId}/monitoring`;
export const siteAlertsHref = (siteId: string): string => `/alerts-analysis?siteId=${siteId}`;
export const siteTicketsHref = (siteId: string): string => `/maintenance?siteId=${siteId}`;

export const SITE_LINK_CLASS = 'font-medium text-brand-700 hover:underline';

/** Site name as a link to its công trình page; plain text (or `fallback`) when the id is missing. `stopPropagation` keeps a click from reaching a clickable row/card. */
export function SiteNameLink({ siteId, name, stopPropagation, className = SITE_LINK_CLASS, fallback = '–', children }: {
  siteId: string | null | undefined; name: string | null | undefined; stopPropagation?: boolean; className?: string; fallback?: string; children?: ReactNode;
}) {
  const label = children ?? name ?? fallback;
  if (!siteId) return <>{label}</>;
  return <Link href={projectHref(siteId)} className={className} onClick={stopPropagation ? (e) => e.stopPropagation() : undefined}>{label}</Link>;
}
