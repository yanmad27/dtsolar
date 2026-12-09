'use client';
import type { ComponentType, ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, Building2, LogOut, Search, Sun } from 'lucide-react';
import { cn } from '../cn';
import { focusRing } from '../ui/styles';

export interface NavItem { to: string; label: string; icon: ComponentType<{ size?: number }> }

export interface AppShellProps {
  nav: NavItem[];
  children: ReactNode;
  organizationName?: string;
  organizationCode?: string;
  userName?: string;
  onLogout: () => void;
  brand?: string;
  tagline?: string;
}

/** Presentational shell: dark-green sidebar + top bar. Data (user, nav) is passed in; no fetching here. */
export function AppShell({ nav, children, organizationName, organizationCode, userName, onLogout, brand = 'DT ENERGY AI', tagline = 'Quản lý toàn diện hệ thống điện mặt trời với sức mạnh AI' }: AppShellProps) {
  const pathname = usePathname();
  return (
    <div className="flex min-h-screen">
      <aside className="flex w-64 shrink-0 flex-col bg-gradient-to-b from-brand-800 to-brand-900 text-white">
        <div className="flex items-center gap-2 px-5 py-5 text-lg font-bold"><Sun className="text-brand-500" aria-hidden="true" /> {brand}</div>
        <nav aria-label="Điều hướng chính" className="flex flex-col gap-1 px-3">
          {nav.map(({ to, label, icon: Icon }) => {
            const active = pathname === to || pathname.startsWith(`${to}/`);
            return (
              <Link key={to} href={to} aria-current={active ? 'page' : undefined} className={cn('flex items-center gap-3 rounded-control px-4 py-2.5 text-sm', focusRing, active ? 'bg-brand-600 font-semibold' : 'text-green-50/80 hover:bg-white/10')}>
                <Icon size={18} /> {label}
              </Link>
            );
          })}
        </nav>
        <p className="mt-auto p-5 text-sm italic text-green-100/80">{tagline}</p>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-4 border-b border-line bg-surface px-6 py-3">
          <div className="flex flex-1 items-center gap-2 rounded-control border border-line px-3 py-2 text-muted focus-within:ring-2 focus-within:ring-brand-600">
            <Search size={16} aria-hidden="true" />
            <input aria-label="Tìm kiếm" className="w-full bg-transparent text-sm outline-none" placeholder="Tìm kiếm khách hàng, công trình, thiết bị..." />
          </div>
          <button type="button" aria-label="Thông báo" className={cn('relative rounded-control p-2', focusRing)}><Bell size={20} /></button>
          <div className="flex items-center gap-2 rounded-control border border-line px-3 py-1.5 text-sm font-medium">
            <Building2 size={16} aria-hidden="true" /> <span title={organizationName}>{organizationName ?? organizationCode}</span> <span className="text-xs text-muted">({organizationCode})</span>
          </div>
          <span className="text-sm">{userName}</span>
          <button type="button" aria-label="Đăng xuất" className={cn('rounded-control p-2 text-muted', focusRing)} onClick={onLogout}><LogOut size={18} /></button>
        </header>
        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
