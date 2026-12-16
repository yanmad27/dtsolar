// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { AppShell, useShellSearch, type ShellSearchOption } from './index';

vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard' }));
vi.mock('next/link', () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
afterEach(cleanup);

const OPTS: ShellSearchOption[] = [{ key: 'a', label: 'Khách A' }, { key: 'b', label: 'Khách B' }, { key: 'c', label: 'Khách C' }];

function Page({ onSelect = () => {}, options = OPTS, emptyText }: { onSelect?: (o: ShellSearchOption) => void; options?: ShellSearchOption[]; emptyText?: string }) {
  const [q, setQ] = useState('');
  useShellSearch({ value: q, onChange: setQ, results: { options, onSelect, emptyText } });
  return <p>trang</p>;
}
const shell = (page: React.ReactNode) => <AppShell nav={[]} onLogout={() => {}}>{page}</AppShell>;
const box = () => screen.getByRole('combobox');

describe('AppShell search results slot (#115)', () => {
  it('combobox ARIA follows the keyboard', async () => {
    const onSelect = vi.fn();
    const u = userEvent.setup();
    render(shell(<Page onSelect={onSelect} />));
    expect(box().getAttribute('aria-expanded')).toBe('false');
    expect(box().getAttribute('aria-autocomplete')).toBe('list');
    expect(box().getAttribute('aria-activedescendant')).toBeNull();
    await u.click(box());
    await u.keyboard('{ArrowDown}');
    const list = screen.getByRole('listbox');
    const opts = screen.getAllByRole('option');
    expect(box().getAttribute('aria-expanded')).toBe('true');
    expect(box().getAttribute('aria-controls')).toBe(list.id);
    expect(box().getAttribute('aria-activedescendant')).toBe(opts[0].id);
    expect(opts[0].getAttribute('aria-selected')).toBe('true');
    expect(opts[1].getAttribute('aria-selected')).toBe('false');
    await u.keyboard('{ArrowDown}');
    expect(box().getAttribute('aria-activedescendant')).toBe(opts[1].id);
    await u.keyboard('{ArrowUp}{ArrowUp}');
    expect(box().getAttribute('aria-activedescendant')).toBe(opts[2].id); // wraps
    await u.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledWith(OPTS[2]);
    expect(box().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('Escape closes and clears the active option; typing reopens', async () => {
    const u = userEvent.setup();
    render(shell(<Page />));
    await u.type(box(), 'k');
    expect(box().getAttribute('aria-expanded')).toBe('true');
    await u.keyboard('{ArrowDown}');
    expect(box().getAttribute('aria-activedescendant')).not.toBeNull();
    await u.keyboard('{Escape}');
    expect(box().getAttribute('aria-expanded')).toBe('false');
    expect(box().getAttribute('aria-activedescendant')).toBeNull();
    await u.keyboard('k');
    expect(box().getAttribute('aria-expanded')).toBe('true');
  });

  it('shows emptyText without a listbox', async () => {
    const u = userEvent.setup();
    render(shell(<Page options={[]} emptyText="Không có kết quả" />));
    await u.type(box(), 'x');
    expect(screen.getByText('Không có kết quả')).toBeTruthy();
    expect(box().getAttribute('aria-expanded')).toBe('true');
    expect(box().getAttribute('aria-controls')).toBeNull();
  });

  it('option ids are unique across two AppShell instances', async () => {
    const u = userEvent.setup();
    render(<>{shell(<Page />)}{shell(<Page />)}</>);
    const [b1, b2] = screen.getAllByRole('combobox');
    await u.click(b1); await u.keyboard('{ArrowDown}');
    await u.click(b2); await u.keyboard('{ArrowDown}');
    const ids = screen.getAllByRole('option').map((o) => o.id);
    expect(ids).toHaveLength(3); // first closed on blur
    await u.click(b1); await u.keyboard('{ArrowDown}');
    const all = screen.getAllByRole('combobox').map((b) => b.getAttribute('aria-controls'));
    expect(new Set(all).size).toBe(2);
    expect(new Set(screen.getAllByRole('option').map((o) => o.id)).size).toBe(screen.getAllByRole('option').length);
    expect(b1.getAttribute('aria-activedescendant')).not.toBe(b2.getAttribute('aria-activedescendant'));
  });

  it('popover is absolutely positioned inside the input wrapper (follows scroll, not fixed)', async () => {
    const u = userEvent.setup();
    render(shell(<Page />));
    await u.click(box()); await u.keyboard('{ArrowDown}');
    const pop = screen.getByTestId('shell-search-results');
    expect(pop.className).toContain('absolute');
    expect(pop.className).not.toContain('fixed');
    expect(pop.parentElement!.className).toContain('relative');
    expect(pop.parentElement!.contains(box())).toBe(true);
  });

  it('no slot: plain search field, no combobox semantics', () => {
    function Plain() { useShellSearch({ placeholder: 'Tìm' }); return null; }
    render(shell(<Plain />));
    const input = screen.getByRole('searchbox');
    expect(input.getAttribute('role')).toBeNull();
    expect(input.hasAttribute('aria-expanded')).toBe(false);
    expect(input.parentElement!.tagName).toBe('LABEL');
    expect(input.closest('header')!.querySelector('.relative.w-full')).toBeNull();
  });
});
