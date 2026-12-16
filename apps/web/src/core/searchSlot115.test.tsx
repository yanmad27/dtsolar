// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { AppShell, useShellSearch, type ShellSearchOption } from './index';

vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard' }));
vi.mock('next/link', () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
afterEach(cleanup);

const OPTS: ShellSearchOption[] = [{ key: 'a', label: 'Khách A' }, { key: 'b', label: 'Khách B' }, { key: 'c', label: 'Khách C' }];

function Page({ onSelect = () => {}, options = OPTS, emptyText, auto }: { onSelect?: (o: ShellSearchOption) => void; options?: ShellSearchOption[]; emptyText?: string; auto?: boolean }) {
  const [q, setQ] = useState('');
  useShellSearch({ value: q, onChange: setQ, results: { options, onSelect, emptyText, autoHighlightFirst: auto } });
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

  it('click selects, calls onSelect and keeps focus on the input', async () => {
    const onSelect = vi.fn();
    render(shell(<Page onSelect={onSelect} />));
    fireEvent.focus(box()); box().focus();
    fireEvent.change(box(), { target: { value: 'k' } });
    const opt = screen.getAllByRole('option')[1];
    expect(fireEvent.mouseDown(opt)).toBe(false); // default prevented: no blur
    fireEvent.click(opt);
    expect(onSelect).toHaveBeenCalledWith(OPTS[1]);
    expect(document.activeElement).toBe(box());
  });

  it('mousedown on the popover container is prevented (padding/scrollbar/empty text)', async () => {
    render(shell(<Page options={[]} emptyText="Không có kết quả" />));
    fireEvent.change(box(), { target: { value: 'x' } });
    expect(fireEvent.mouseDown(screen.getByText('Không có kết quả'))).toBe(false);
    expect(box().getAttribute('aria-expanded')).toBe('true');
  });

  it('Enter with no active option does not select', async () => {
    const onSelect = vi.fn();
    const u = userEvent.setup();
    render(shell(<Page onSelect={onSelect} />));
    await u.type(box(), 'k');
    await u.keyboard('{Enter}');
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('IME composition keys are ignored', async () => {
    const onSelect = vi.fn();
    const u = userEvent.setup();
    render(shell(<Page onSelect={onSelect} />));
    await u.type(box(), 'k');
    fireEvent.keyDown(box(), { key: 'ArrowDown', isComposing: true });
    fireEvent.keyDown(box(), { key: 'ArrowDown', keyCode: 229 });
    expect(box().getAttribute('aria-activedescendant')).toBeNull();
    await u.keyboard('{ArrowDown}');
    fireEvent.keyDown(box(), { key: 'Enter', isComposing: true });
    fireEvent.keyDown(box(), { key: 'Enter', keyCode: 229 });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('active option survives a results refresh by key, and clears when its key disappears', async () => {
    const u = userEvent.setup();
    const { rerender } = render(shell(<Page />));
    await u.type(box(), 'k');
    await u.keyboard('{ArrowDown}{ArrowDown}'); // b
    rerender(shell(<Page options={[OPTS[2], OPTS[1]]} />));
    const opts = screen.getAllByRole('option');
    expect(box().getAttribute('aria-activedescendant')).toBe(opts[1].id);
    expect(opts[1].textContent).toBe('Khách B');
    rerender(shell(<Page options={[OPTS[0], OPTS[2]]} />));
    expect(box().getAttribute('aria-activedescendant')).toBeNull();
  });

  it('blur outside closes the list; option ids are index-based IDREFs', async () => {
    const u = userEvent.setup();
    render(<>{shell(<Page />)}<button>ngoài</button></>);
    await u.type(box(), 'k');
    expect(screen.getAllByRole('option').every((o) => /^[^\s]+-opt-\d+$/.test(o.id))).toBe(true);
    await u.click(screen.getByText('ngoài'));
    expect(box().getAttribute('aria-expanded')).toBe('false');
  });

  it('scrolls the active option into view when supported', async () => {
    const spy = vi.fn();
    (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView = spy;
    const u = userEvent.setup();
    render(shell(<Page />));
    await u.type(box(), 'k');
    await u.keyboard('{ArrowDown}');
    expect(spy).toHaveBeenCalledWith({ block: 'nearest' });
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it('autoHighlightFirst: Enter alone selects the first option; ARIA reflects it', async () => {
    const onSelect = vi.fn();
    const u = userEvent.setup();
    render(shell(<Page auto onSelect={onSelect} />));
    await u.type(box(), 'k');
    const opts = screen.getAllByRole('option');
    expect(box().getAttribute('aria-activedescendant')).toBe(opts[0].id);
    expect(opts[0].getAttribute('aria-selected')).toBe('true');
    await u.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledWith(OPTS[0]);
  });

  it('autoHighlightFirst: ArrowDown moves from the first to the second; ArrowUp wraps', async () => {
    const u = userEvent.setup();
    render(shell(<Page auto />));
    await u.type(box(), 'k');
    await u.keyboard('{ArrowDown}');
    expect(box().getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[1].id);
    await u.keyboard('{ArrowUp}{ArrowUp}');
    expect(box().getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[2].id);
  });

  it('autoHighlightFirst: resets to first on results change, keeps an arrowed key that still exists', async () => {
    const u = userEvent.setup();
    const { rerender } = render(shell(<Page auto />));
    await u.type(box(), 'k');
    rerender(shell(<Page auto options={[OPTS[2], OPTS[1]]} />));
    expect(box().getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[0].id);
    await u.keyboard('{ArrowDown}'); // -> OPTS[1]
    rerender(shell(<Page auto options={[OPTS[0], OPTS[1]]} />));
    expect(screen.getAllByRole('option')[1].getAttribute('aria-selected')).toBe('true');
    rerender(shell(<Page auto options={[OPTS[2], OPTS[0]]} />)); // arrowed key gone
    expect(screen.getAllByRole('option')[0].getAttribute('aria-selected')).toBe('true');
  });

  it('autoHighlightFirst unset: Enter alone selects nothing', async () => {
    const onSelect = vi.fn();
    const u = userEvent.setup();
    render(shell(<Page onSelect={onSelect} />));
    await u.type(box(), 'k');
    expect(box().getAttribute('aria-activedescendant')).toBeNull();
    await u.keyboard('{Enter}');
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('autoHighlightFirst: Escape closes, no active descendant, Enter does nothing', async () => {
    const onSelect = vi.fn();
    const u = userEvent.setup();
    render(shell(<Page auto onSelect={onSelect} />));
    await u.type(box(), 'k');
    await u.keyboard('{Escape}{Enter}');
    expect(box().getAttribute('aria-activedescendant')).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('autoHighlightFirst: typing after arrowing resets the highlight to the first option', async () => {
    const u = userEvent.setup();
    render(shell(<Page auto />));
    await u.type(box(), 'k');
    await u.keyboard('{ArrowDown}');
    const opts = screen.getAllByRole('option');
    expect(box().getAttribute('aria-activedescendant')).toBe(opts[1].id);
    await u.keyboard('a');
    expect(box().getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[0].id);
  });

  it('autoHighlightFirst: IME Enter (isComposing / keyCode 229) does not select', async () => {
    const onSelect = vi.fn();
    const u = userEvent.setup();
    render(shell(<Page auto onSelect={onSelect} />));
    await u.type(box(), 'k');
    expect(box().getAttribute('aria-activedescendant')).not.toBeNull();
    fireEvent.keyDown(box(), { key: 'Enter', isComposing: true });
    fireEvent.keyDown(box(), { key: 'Enter', keyCode: 229 });
    expect(onSelect).not.toHaveBeenCalled();
  });
});
