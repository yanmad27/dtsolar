'use client';
import type { ReactNode } from 'react';
import { Bell, Building2, ChevronDown, LogOut, Search } from 'lucide-react';
import { cn } from '../cn';
import { Popover } from '../overlay/Popover';
import { focusRing } from '../ui/styles';
import { ShellSearchInput } from './ShellSearch';

export interface BellSlot {
  /** Unread count; 0/undefined hides the badge. Shows "9+" above 9. */
  count?: number;
  /** Dropdown content (feed is provided by the feature issue); receives `close`. Without it the bell is a plain button. */
  panel?: ReactNode | ((close: () => void) => ReactNode);
  label?: string;
}

export interface TopBarProps {
  organizationName?: string;
  organizationCode?: string;
  userName?: string;
  onLogout: () => void;
  bell?: BellSlot;
  /** Optional extra line in the tenant dropdown (e.g. the "mô phỏng" marker). Nothing is rendered by default. */
  tenantExtra?: ReactNode;
  /** Org-level simulated-data marker (R5): shows "Dữ liệu mô phỏng" in the tenant dropdown. Off by default; P0 wires it from the org demo clock. */
  simulated?: boolean;
}

export function TopBar({ organizationName, organizationCode, userName, onLogout, bell, tenantExtra, simulated }: TopBarProps) {
  const count = bell?.count ?? 0;
  const bellLabel = bell?.label ?? 'Thông báo';
  const bellButton = (p: object = {}) => (
    <button type="button" {...p} aria-label={count > 0 ? `${bellLabel} (${count} chưa đọc)` : bellLabel} className={cn('relative mr-3 rounded-control p-2 text-ink', focusRing)}>
      <Bell size={24} strokeWidth={2} aria-hidden="true" />
      {count > 0 && <span data-testid="bell-badge" className="absolute -right-[5px] -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-sev-high px-1 text-xs font-bold leading-none text-white">{count > 9 ? '9+' : count}</span>}
    </button>
  );
  return (
    <header className="flex h-[78px] items-center gap-4 bg-surface pl-7 pr-4">
      <div className="flex min-w-0 flex-1"><ShellSearchInput icon={<Search size={24} aria-hidden="true" />} /></div>
      {bell?.panel ? (
        <Popover align="end" label={bellLabel} trigger={(p) => bellButton(p)} panelClassName="w-80">{bell.panel}</Popover>
      ) : bellButton()}
      <span className="mr-[9px] h-6 w-px bg-line" aria-hidden="true" />
      <Popover align="end" label="Tài khoản và tổ chức" panelClassName="w-64"
        trigger={(p) => (
          <button type="button" {...p} className={cn('flex items-center gap-3 rounded-control pl-2 pr-2 py-1.5 text-[17.15px] font-semibold text-ink', focusRing)}>
            <span className="flex h-[38px] w-[38px] items-center justify-center rounded-full border border-line bg-slate-50"><Building2 size={22} strokeWidth={2} aria-hidden="true" /></span>
            <span title={organizationName}>{organizationCode ?? organizationName}</span>
            <ChevronDown size={20} strokeWidth={2.25} className="ml-2.5" aria-hidden="true" />
          </button>
        )}>
        {(close) => (
          <div className="text-sm">
            <div className="border-b border-line px-4 py-3">
              {userName && <p className="font-semibold text-ink">{userName}</p>}
              {organizationName && <p className="text-muted">{organizationName}</p>}
              {(simulated || tenantExtra) && <div className="mt-1" data-testid="tenant-extra">{simulated && <p className="text-xs font-medium text-sev-medium">Dữ liệu mô phỏng</p>}{tenantExtra}</div>}
            </div>
            <button type="button" onClick={() => { close(); onLogout(); }} className={cn('flex w-full items-center gap-2 px-4 py-2.5 text-left hover:bg-slate-100', focusRing)}>
              <LogOut size={16} aria-hidden="true" /> Đăng xuất
            </button>
          </div>
        )}
      </Popover>
    </header>
  );
}
