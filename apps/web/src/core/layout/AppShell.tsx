'use client';
import type { ReactNode } from 'react';
import { Sidebar, type NavItem } from './Sidebar';
import { TopBar, type BellSlot } from './TopBar';
import { ShellSearchProvider } from './ShellSearch';

export type { NavItem };

export interface AppShellProps {
  nav: NavItem[];
  children: ReactNode;
  organizationName?: string;
  organizationCode?: string;
  userName?: string;
  onLogout: () => void;
  brand?: string;
  /** Footer tagline lines over the sidebar art. */
  taglineLines?: string[];
  /** Bell badge count and dropdown content (notifications feed, P0). */
  bell?: BellSlot;
  /** Optional extra line in the tenant dropdown; nothing by default. */
  tenantExtra?: ReactNode;
  /** Org-level "Dữ liệu mô phỏng" line in the tenant dropdown (R5); off by default. */
  simulated?: boolean;
}

/** Presentational shell: gradient sidebar + top bar. Data is passed in; pages customise the search via `useShellSearch`. */
export function AppShell({ nav, children, organizationName, organizationCode, userName, onLogout, brand, taglineLines, bell, tenantExtra, simulated }: AppShellProps) {
  return (
    <ShellSearchProvider>
      <div className="flex min-h-screen">
        <Sidebar nav={nav} brand={brand} taglineLines={taglineLines} />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar organizationName={organizationName} organizationCode={organizationCode} userName={userName} onLogout={onLogout} bell={bell} tenantExtra={tenantExtra} simulated={simulated} />
          <main className="flex-1 p-6 pt-2">{children}</main>
        </div>
      </div>
    </ShellSearchProvider>
  );
}
