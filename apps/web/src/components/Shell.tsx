'use client';
import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { ChartColumn, House, Monitor, Settings, TriangleAlert, Users } from 'lucide-react';
import { AppShell, SolarPanelIcon, ToolsIcon, type NavItem } from '@/core';
import { useAuth } from '@/lib/api/auth';
import { useIsDemoOrg } from '@/lib/api/hooks';
import { OnboardingHost } from './onboarding/OnboardingHost';
import { SupportWidget } from './support/SupportWidget';
import { GlobalSearch } from './shell/GlobalSearch';
import { useBellSlot } from './shell/NotificationBell';

const nav: NavItem[] = [
  { to: '/dashboard', label: 'Tổng quan', icon: House },
  { to: '/customers', label: 'Khách hàng', icon: Users },
  { to: '/projects', label: 'Công trình', icon: SolarPanelIcon },
  { to: '/monitoring', label: 'Giám sát', icon: Monitor, match: ['/sites'] },
  { to: '/alerts-analysis', label: 'Cảnh báo', icon: TriangleAlert },
  { to: '/maintenance', label: 'Bảo trì', icon: ToolsIcon },
  { to: '/reports', label: 'Báo cáo', icon: ChartColumn },
  { to: '/settings', label: 'Cài đặt', icon: Settings },
];

export function Shell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const router = useRouter();
  const bell = useBellSlot();
  const simulated = useIsDemoOrg();
  return (
    <AppShell nav={nav} organizationName={user?.organizationName} organizationCode={user?.organizationCode} userName={user?.fullName} bell={bell} simulated={simulated} onLogout={async () => { await logout(); router.replace('/login'); }}>
      <GlobalSearch />
      {children}
      <OnboardingHost />
      <SupportWidget />
    </AppShell>
  );
}
