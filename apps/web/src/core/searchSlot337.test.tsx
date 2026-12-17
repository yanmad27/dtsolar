// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { AppShell, useShellSearch, type ShellSearchOption, type ShellSearchResults } from './index';

vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard' }));
vi.mock('next/link', () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
afterEach(cleanup);

const OPTS: ShellSearchOption[] = [
  { key: 'c1', label: 'Khách A', group: 'Khách hàng' },
  { key: 'c2', label: 'Khách B', group: 'Khách hàng' },
  { key: 's1', label: 'Site X', group: 'Công trình' },
  { key: 's2', label: 'Site Y', group: 'Công trình' },
];

function Page({ results }: { results: Partial<ShellSearchResults> }) {
  const [q, setQ] = useState('');
  useShellSearch({ value: q, onChange: setQ, results: { options: OPTS, onSelect: () => {}, ...results } });
  return <p>trang</p>;
}
const shell = (results: Partial<ShellSearchResults>) => <AppShell nav={[]} onLogout={() => {}}><Page results={results} /></AppShell>;
const box = () => screen.getByRole('combobox');

describe('search slot option groups and error role (#337)', () => {
  it('exposes named role=group elements; headings are not options', async () => {
    const u = userEvent.setup();
    render(shell({}));
    await u.type(box(), 'k');
    const groups = screen.getAllByRole('group', { name: /Khách hàng|Công trình/ });
    expect(groups.map((g) => g.getAttribute('aria-label') ?? g.textContent)).toHaveLength(2);
    expect(screen.getByRole('group', { name: 'Khách hàng' })).toBeTruthy();
    const sites = screen.getByRole('group', { name: 'Công trình' });
    expect(within(sites).getAllByRole('option').map((o) => o.textContent)).toEqual(['Site X', 'Site Y']);
    expect(screen.getAllByRole('option')).toHaveLength(4);
    expect(screen.queryByRole('option', { name: 'Khách hàng' })).toBeNull();
    expect(screen.getByRole('listbox')).toBeTruthy();
    // name is announced once: group carries aria-label, visual heading is aria-hidden
    const heading = screen.getByText('Khách hàng');
    expect(heading.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByRole('group', { name: 'Khách hàng' }).getAttribute('aria-label')).toBe('Khách hàng');
    expect(screen.getByRole('group', { name: 'Khách hàng' }).hasAttribute('aria-labelledby')).toBe(false);
  });

  it('arrow keys move linearly across groups (headings skipped); Enter selects the active option', async () => {
    const onSelect = vi.fn();
    const u = userEvent.setup();
    render(shell({ onSelect }));
    await u.type(box(), 'k');
    const opts = screen.getAllByRole('option');
    await u.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(box().getAttribute('aria-activedescendant')).toBe(opts[2].id);
    expect(opts[2].closest('[role="group"]')?.getAttribute('aria-label')).toBe('Công trình');
    await u.keyboard('{ArrowUp}');
    expect(box().getAttribute('aria-activedescendant')).toBe(opts[1].id);
    await u.keyboard('{ArrowDown}{Enter}');
    expect(onSelect).toHaveBeenCalledWith(OPTS[2]);
  });

  it('autoHighlightFirst works with groups', async () => {
    const onSelect = vi.fn();
    const u = userEvent.setup();
    render(shell({ onSelect, autoHighlightFirst: true }));
    await u.type(box(), 'k');
    expect(box().getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[0].id);
    await u.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledWith(OPTS[0]);
  });

  it('non-consecutive repeats of a group form separate groups; ungrouped options stay ungrouped', async () => {
    const u = userEvent.setup();
    const options = [{ key: 'a', label: 'A', group: 'G' }, { key: 'b', label: 'B' }, { key: 'c', label: 'C', group: 'G' }];
    render(shell({ options }));
    await u.type(box(), 'k');
    expect(screen.getAllByRole('group')).toHaveLength(2);
    expect(screen.getAllByRole('option')).toHaveLength(3);
    expect(screen.getByRole('option', { name: 'B' }).closest('[role="group"]')).toBeNull();
  });

  it('without groups there are no group elements', async () => {
    const u = userEvent.setup();
    render(shell({ options: OPTS.map(({ key, label }) => ({ key, label })) }));
    await u.type(box(), 'k');
    expect(screen.queryAllByRole('group')).toHaveLength(0);
  });

  it('errorText defaults to role=status and can be role=alert; emptyText stays status', async () => {
    const u = userEvent.setup();
    const { unmount } = render(shell({ options: [], errorText: 'Lỗi tìm kiếm', emptyText: 'Trống' }));
    await u.type(box(), 'x');
    expect(screen.getByRole('status').textContent).toBe('Lỗi tìm kiếm');
    expect(screen.queryByRole('alert')).toBeNull();
    unmount();
    render(shell({ options: [], errorText: 'Lỗi tìm kiếm', errorRole: 'alert' }));
    await u.type(box(), 'x');
    expect(screen.getByRole('alert').textContent).toBe('Lỗi tìm kiếm');
    expect(box().getAttribute('aria-expanded')).toBe('true');
    expect(box().getAttribute('aria-controls')).toBeNull();
  });

  it('emptyText is unaffected by errorRole', async () => {
    const u = userEvent.setup();
    render(shell({ options: [], emptyText: 'Trống', errorRole: 'alert' }));
    await u.type(box(), 'x');
    expect(screen.getByRole('status').textContent).toBe('Trống');
  });
});
