// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { House, Users } from 'lucide-react';
import { AppShell, DEFAULT_SEARCH_PLACEHOLDER, useShellSearch, type AppShellProps } from '@/core';

const path = '/customers/12';
vi.mock('next/navigation', () => ({ usePathname: () => path }));
afterEach(cleanup);

const nav = [{ to: '/dashboard', label: 'Tổng quan', icon: House }, { to: '/customers', label: 'Khách hàng', icon: Users }];
const shell = (props: Partial<AppShellProps> = {}, child: React.ReactNode = <p>nội dung</p>) =>
  render(<AppShell nav={nav} organizationCode="DTSOLAR" organizationName="Công ty DT Solar" userName="Quản trị" onLogout={() => {}} {...props}>{child}</AppShell>);

describe('AppShell', () => {
  it('marks the nav item for the current route active', () => {
    shell();
    expect(screen.getByText('Khách hàng').closest('a')?.getAttribute('aria-current')).toBe('page');
    expect(screen.getByText('Tổng quan').closest('a')?.getAttribute('aria-current')).toBeNull();
  });
  it('shows the default search placeholder and the tagline', () => {
    shell();
    expect(screen.getByRole('searchbox').getAttribute('placeholder')).toBe(DEFAULT_SEARCH_PLACEHOLDER);
    expect(screen.getByTestId('sidebar-tagline').textContent).toBe('Quản lý toàn diệnhệ thống điện mặt trờivới sức mạnh AI');
  });
  it('lets a page override placeholder and control the value', () => {
    function Page() {
      const [q, setQ] = useState('');
      useShellSearch({ placeholder: 'Tìm kiếm phiếu bảo trì', value: q, onChange: setQ });
      return <p>kết quả: {q}</p>;
    }
    shell({}, <Page />);
    const box = screen.getByRole('searchbox') as HTMLInputElement;
    expect(box.placeholder).toBe('Tìm kiếm phiếu bảo trì');
    fireEvent.change(box, { target: { value: 'abc' } });
    expect(box.value).toBe('abc');
    expect(screen.getByText('kết quả: abc')).toBeTruthy();
  });
  it('restores the default search when the page unmounts', () => {
    function Page() { useShellSearch({ placeholder: 'riêng' }); return null; }
    const { rerender } = shell({}, <Page />);
    expect(screen.getByRole('searchbox').getAttribute('placeholder')).toBe('riêng');
    rerender(<AppShell nav={nav} onLogout={() => {}}><p>x</p></AppShell>);
    expect(screen.getByRole('searchbox').getAttribute('placeholder')).toBe(DEFAULT_SEARCH_PLACEHOLDER);
  });
  it('bell badge: count renders, 0 hides', () => {
    shell({ bell: { count: 3 } });
    expect(screen.getByTestId('bell-badge').textContent).toBe('3');
    cleanup();
    shell({ bell: { count: 0 } });
    expect(screen.queryByTestId('bell-badge')).toBeNull();
  });
  it('bell opens the provided panel', () => {
    shell({ bell: { count: 1, panel: <p>Hộp thông báo</p> } });
    fireEvent.click(screen.getByRole('button', { name: /Thông báo/ }));
    expect(screen.getByText('Hộp thông báo')).toBeTruthy();
  });
  it('tenant chip shows only the code; menu holds user, org, extra line and logout', () => {
    const out = vi.fn();
    shell({ onLogout: out, tenantExtra: <span>mô phỏng</span> });
    expect(screen.queryByText('Quản trị')).toBeNull();
    expect(screen.queryByText('Đăng xuất')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /DTSOLAR/ }));
    expect(screen.getByText('Quản trị')).toBeTruthy();
    expect(screen.getByText('Công ty DT Solar')).toBeTruthy();
    expect(screen.getByText('mô phỏng')).toBeTruthy();
    fireEvent.click(screen.getByText('Đăng xuất'));
    expect(out).toHaveBeenCalledOnce();
  });
  it('renders no extra tenant line by default', () => {
    shell();
    fireEvent.click(screen.getByRole('button', { name: /DTSOLAR/ }));
    expect(screen.queryByTestId('tenant-extra')).toBeNull();
  });
});
