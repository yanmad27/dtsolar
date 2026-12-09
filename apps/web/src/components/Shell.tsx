'use client';
import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { BarChart3, ClipboardList, Home, MonitorSmartphone, Settings, TriangleAlert, Users, Wrench } from 'lucide-react';
import { AppShell, type NavItem } from '@/core';
import { useAuth } from '@/lib/api/auth';

const nav: NavItem[] = [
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
  const router = useRouter();
  return (
    <AppShell nav={nav} organizationName={user?.organizationName} organizationCode={user?.organizationCode} userName={user?.fullName} onLogout={async () => { await logout(); router.replace('/login'); }}>
      {children}
    </AppShell>
  );
}
