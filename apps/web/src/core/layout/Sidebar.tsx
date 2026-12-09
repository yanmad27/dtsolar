'use client';
import type { ComponentType } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '../cn';
import { focusRing } from '../ui/styles';

export interface NavItem {
  to: string; label: string; icon: ComponentType<{ size?: number; strokeWidth?: number }>;
  /** Extra route prefixes that also activate this entry (e.g. `/sites` → Giám sát). */
  match?: string[];
}

export interface SidebarProps {
  nav: NavItem[];
  brand?: string;
  /** Lines of the italic footer tagline, shown over the art. */
  taglineLines?: string[];
}

export const DEFAULT_TAGLINE_LINES = ['Quản lý toàn diện', 'hệ thống điện mặt trời', 'với sức mạnh AI'];

const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

/** An entry is active on its own route, its sub-routes (`/projects/add`) and any `match` alias (`/sites/12/monitoring`). */
export const isActiveRoute = (pathname: string, item: Pick<NavItem, 'to' | 'match'>) => under(pathname, item.to) || (item.match ?? []).some((m) => under(pathname, m));

export function Sidebar({ nav, brand = 'DT ENERGY AI', taglineLines = DEFAULT_TAGLINE_LINES }: SidebarProps) {
  const pathname = usePathname();
  return (
    <aside className="relative flex w-64 shrink-0 flex-col overflow-hidden bg-gradient-to-b from-[#0b2a3d] via-[#0f3d30] to-[#14532d] text-white lg:w-[258px]">
      <div className="flex h-[78px] items-center gap-2.5 border-b border-white/10 px-6">
        <img src="/dt-logo.svg" alt="" width={44} height={30} />
        <span className="text-[22px] font-bold tracking-tight">{brand}</span>
      </div>
      <nav aria-label="Điều hướng chính" className="mt-6 flex flex-col gap-1.5 px-3">
        {nav.map((item) => {
          const { to, label, icon: Icon } = item;
          const active = isActiveRoute(pathname, item);
          return (
            <Link key={to} href={to} aria-current={active ? 'page' : undefined}
              className={cn('flex h-[46px] items-center gap-3.5 rounded-lg px-3.5 text-base', focusRing, active ? 'bg-brand-600 font-semibold shadow-sm' : 'text-white/90 hover:bg-white/10')}>
              <span aria-hidden="true" className="flex"><Icon size={22} strokeWidth={1.75} /></span> {label}
            </Link>
          );
        })}
      </nav>
      <div className="relative mt-auto h-[232px]">
        <img src="/sidebar-art.jpg" alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover object-[50%_50%]" />
        <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-b from-[#0f3d30] from-0% via-[#0f3d30]/35 via-30% to-transparent to-60%" />
        <p className="absolute inset-x-0 top-7 px-6 text-[17px] italic leading-snug text-white" data-testid="sidebar-tagline">
          {taglineLines.map((l) => <span key={l} className="block">{l}</span>)}
        </p>
      </div>
    </aside>
  );
}
