// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { House, Users } from 'lucide-react';
import { AppShell, DEFAULT_SEARCH_PLACEHOLDER, useShellSearch, type AppShellProps } from '@/core';

let path = '/customers/12';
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

describe('search owners', () => {
  const Reg = ({ ph }: { ph: string }) => { useShellSearch({ placeholder: ph }); return null; };
  const ph = () => screen.getByRole('searchbox').getAttribute('placeholder');
  const App = ({ a, b }: { a: boolean; b: boolean }) => <AppShell nav={nav} onLogout={() => {}}>{a && <Reg ph="A" />}{b && <Reg ph="B" />}</AppShell>;
  it('unmounting A keeps B; unmounting B restores A; none restores default', () => {
    const { rerender } = render(<App a b={false} />);
    rerender(<App a b />);
    expect(ph()).toBe('B');
    rerender(<App a={false} b />);
    expect(ph()).toBe('B');
    rerender(<App a b />); // A remounts and registers last
    expect(ph()).toBe('A');
    rerender(<App a b={false} />);
    expect(ph()).toBe('A');
    rerender(<App a={false} b={false} />);
    expect(ph()).toBe(DEFAULT_SEARCH_PLACEHOLDER);
  });
  it('route switch: new page registers while the old one unmounts', () => {
    const Page = ({ p }: { p: string }) => <Reg key={p} ph={p} />;
    const { rerender } = render(<AppShell nav={nav} onLogout={() => {}}><Page p="một" /></AppShell>);
    rerender(<AppShell nav={nav} onLogout={() => {}}><Page p="hai" /></AppShell>);
    expect(ph()).toBe('hai');
  });
});

describe('nav aliases', () => {
  const aliasNav = [{ to: '/projects', label: 'Công trình', icon: House }, { to: '/monitoring', label: 'Giám sát', icon: Users, match: ['/sites'] }];
  const active = (p: string) => { path = p; render(<AppShell nav={aliasNav} onLogout={() => {}}>x</AppShell>); const r = ['Công trình', 'Giám sát'].filter((l) => screen.getByText(l).closest('a')?.getAttribute('aria-current') === 'page'); cleanup(); return r; };
  it('/sites/12/monitoring → Giám sát; /projects/add → Công trình', () => {
    expect(active('/sites/12/monitoring')).toEqual(['Giám sát']);
    expect(active('/projects/add')).toEqual(['Công trình']);
    expect(active('/monitoring')).toEqual(['Giám sát']);
  });
});

describe('simulated marker', () => {
  it('shows "Dữ liệu mô phỏng" only when simulated', () => {
    shell({ simulated: true });
    fireEvent.click(screen.getByRole('button', { name: /DTSOLAR/ }));
    expect(screen.getByText('Dữ liệu mô phỏng')).toBeTruthy();
  });
});
