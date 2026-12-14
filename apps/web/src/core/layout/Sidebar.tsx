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
    // The aside is a width-reserving, page-height navy column; the panel inside is `fixed` to the viewport, so it stays pinned and full height
    // regardless of the page height or any ancestor (unlike `sticky`, which releases once the containing flex row ends or is shorter than the document).
    <aside className="w-64 shrink-0 bg-sidebar lg:w-[258px]">
      <div className="fixed inset-y-0 left-0 flex w-64 flex-col overflow-hidden bg-sidebar text-white lg:w-[258px]">
      <div className="flex h-[78px] items-center gap-[9px] border-b border-sidebar-line pl-6 pr-5">
        <img src="/dt-logo.svg" alt="" width={46} height={32} className="translate-y-px" />
        <span className="whitespace-nowrap text-[25px] font-extrabold tracking-tight">{brand}</span>
      </div>
      <nav aria-label="Điều hướng chính" className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto scroll-py-4 px-3 pb-3 pt-6">
        {nav.map((item) => {
          const { to, label, icon: Icon } = item;
          const active = isActiveRoute(pathname, item);
          return (
            <Link key={to} href={to} aria-current={active ? 'page' : undefined}
              className={cn('flex h-[46px] shrink-0 items-center gap-[21px] rounded-lg px-4 text-[18px]', focusRing, active ? 'bg-gradient-to-b from-[#1b7f35] to-[#168036] font-medium shadow-sm' : 'font-normal text-white/90 hover:bg-white/10')}>
              <span aria-hidden="true" className="flex"><Icon size={26} strokeWidth={2} /></span> {label}
            </Link>
          );
        })}
      </nav>
      {/* Sky (CSS gradient sampled from the design) + the unobscured lower part of the design photo; the tagline is live text over the sky. */}
      <div className="relative mt-auto h-[400px] shrink-0 [@media(max-height:800px)]:hidden" style={{ background: 'linear-gradient(to bottom, #112238 0px, #112342 60px, #0f2548 104px, #102549 134px, #102649 164px, #142a4e 194px, #172d50 224px, #203558 252px)' }}>
        <img src="/sidebar-photo.png" alt="" aria-hidden="true" width={258} height={148} className="absolute bottom-0 left-0 h-[148px] w-[258px] max-w-none [mask-image:linear-gradient(to_bottom,transparent_0,#000_18px)]" />
        <p className="absolute inset-x-0 top-[179px] px-[26px] text-[17.5px] italic leading-[24px] text-white" data-testid="sidebar-tagline">
          {taglineLines.map((l) => <span key={l} className="block">{l}</span>)}
        </p>
      </div>
      </div>
    </aside>
  );
}
