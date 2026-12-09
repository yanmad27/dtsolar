'use client';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BarChart3, Bell, Building2, ClipboardList, Home, LogOut, MonitorSmartphone, Search, Settings, Sun, TriangleAlert, Users, Wrench } from 'lucide-react';
import { useAuth } from '@/lib/api/auth';

const nav = [
  { to: '/dashboard', label: 'Tổng quan', icon: Home },
  { to: '/customers', label: 'Khách hàng', icon: Users },
  { to: '/projects', label: 'Công trình', icon: ClipboardList },
  { to: '/monitoring', label: 'Giám sát', icon: MonitorSmartphone },
  { to: '/alerts-analysis', label: 'Cảnh báo', icon: TriangleAlert },
  { to: '/maintenance', label: 'Bảo trì', icon: Wrench },
  { to: '/reports', label: 'Báo cáo', icon: BarChart3 },
  { to: '/settings', label: 'Cài đặt', icon: Settings },
];

export function Shell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  return (
    <div className="flex min-h-screen">
      <aside className="flex w-64 shrink-0 flex-col bg-gradient-to-b from-brand-800 to-brand-900 text-white">
        <div className="flex items-center gap-2 px-5 py-5 text-lg font-bold"><Sun className="text-green-400" /> DT ENERGY AI</div>
        <nav className="flex flex-col gap-1 px-3">
          {nav.map(({ to, label, icon: Icon }) => {
            const active = pathname === to || pathname.startsWith(`${to}/`);
            return (
              <Link key={to} href={to} className={`flex items-center gap-3 rounded-lg px-4 py-2.5 text-sm ${active ? 'bg-brand-600 font-semibold' : 'text-green-50/80 hover:bg-white/10'}`}>
                <Icon size={18} /> {label}
              </Link>
            );
          })}
        </nav>
        <p className="mt-auto p-5 text-sm italic text-green-100/80">Quản lý toàn diện hệ thống điện mặt trời với sức mạnh AI</p>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-4 border-b border-slate-200 bg-white px-6 py-3">
          <div className="flex flex-1 items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-slate-400">
            <Search size={16} /> <input className="w-full bg-transparent text-sm outline-none" placeholder="Tìm kiếm khách hàng, công trình, thiết bị..." />
          </div>
          <button aria-label="Thông báo" className="relative p-2"><Bell size={20} /></button>
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium"><Building2 size={16} /> <span title={user?.organizationName}>{user?.organizationName ?? user?.organizationCode}</span> <span className="text-xs text-slate-400">({user?.organizationCode})</span></div>
          <span className="text-sm">{user?.fullName}</span>
          <button aria-label="Đăng xuất" className="p-2 text-slate-500" onClick={async () => { await logout(); router.replace('/login'); }}><LogOut size={18} /></button>
        </header>
        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
