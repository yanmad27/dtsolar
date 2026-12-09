'use client';
import type { ComponentType } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '../cn';
import { focusRing } from '../ui/styles';

export interface NavItem { to: string; label: string; icon: ComponentType<{ size?: number; strokeWidth?: number }> }

export interface SidebarProps {
  nav: NavItem[];
  brand?: string;
  /** Lines of the italic footer tagline, shown over the art. */
  taglineLines?: string[];
}

export const DEFAULT_TAGLINE_LINES = ['Quản lý toàn diện', 'hệ thống điện mặt trời', 'với sức mạnh AI'];

export const isActiveRoute = (pathname: string, to: string) => pathname === to || pathname.startsWith(`${to}/`);

export function Sidebar({ nav, brand = 'DT ENERGY AI', taglineLines = DEFAULT_TAGLINE_LINES }: SidebarProps) {
  const pathname = usePathname();
  return (
    <aside className="relative flex w-64 shrink-0 flex-col overflow-hidden bg-gradient-to-b from-[#0b2a3d] via-[#0f3d30] to-[#14532d] text-white lg:w-[258px]">
      <div className="flex h-[78px] items-center gap-2.5 border-b border-white/10 px-6">
        <img src="/dt-logo.svg" alt="" width={44} height={30} />
        <span className="text-[22px] font-bold tracking-tight">{brand}</span>
      </div>
      <nav aria-label="Điều hướng chính" className="mt-6 flex flex-col gap-1.5 px-3">
        {nav.map(({ to, label, icon: Icon }) => {
          const active = isActiveRoute(pathname, to);
          return (
            <Link key={to} href={to} aria-current={active ? 'page' : undefined}
              className={cn('flex h-11 items-center gap-3.5 rounded-lg px-3.5 text-base', focusRing, active ? 'bg-brand-600 font-semibold shadow-sm' : 'text-white/90 hover:bg-white/10')}>
              <Icon size={22} strokeWidth={1.75} /> {label}
            </Link>
          );
        })}
      </nav>
      <div className="relative mt-auto h-64">
        <img src="/sidebar-art.svg" alt="" aria-hidden="true" className="absolute inset-x-0 bottom-0 h-full w-full object-cover" />
        <p className="absolute inset-x-0 top-10 px-6 text-[17px] italic leading-snug text-white/90" data-testid="sidebar-tagline">
          {taglineLines.map((l) => <span key={l} className="block">{l}</span>)}
        </p>
      </div>
    </aside>
  );
}
