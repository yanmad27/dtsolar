// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { Drawer, Menu, Modal, Popover, SidePanel, SplitButton, computePlacement } from '@/core';

afterEach(cleanup);

describe('Popover', () => {
  const ui = () => render(<><Popover trigger={(p) => <button {...p}>mở</button>}><button>trong</button></Popover><button>ngoài</button></>);
  it('toggles, closes on Escape and returns focus', () => {
    ui();
    const t = screen.getByText('mở');
    fireEvent.click(t);
    expect(t.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.keyDown(screen.getByText('trong'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(t);
  });
  it('closes on outside press only', () => {
    ui();
    fireEvent.click(screen.getByText('mở'));
    fireEvent.mouseDown(screen.getByText('trong'));
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.mouseDown(screen.getByText('ngoài'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Menu', () => {
  const setup = () => {
    const a = vi.fn(); const b = vi.fn();
    render(<Menu label="Hành động" items={[{ label: 'Sửa', onSelect: a }, { label: 'Khoá', onSelect: vi.fn(), disabled: true }, { label: 'Xoá', onSelect: b, danger: true }]} />);
    return { a, b, trigger: screen.getByRole('button', { name: 'Hành động' }) };
  };
  it('opens focusing the first item, arrows skip disabled and wrap', () => {
    const { trigger } = setup();
    fireEvent.click(trigger);
    const items = screen.getAllByRole('menuitem');
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[2]);
    fireEvent.keyDown(items[2], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0], { key: 'End' });
    expect(document.activeElement).toBe(items[2]);
    fireEvent.keyDown(items[2], { key: 'Home' });
    expect(document.activeElement).toBe(items[0]);
  });
  it('Enter selects, closes and returns focus to trigger', () => {
    const { a, trigger } = setup();
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getAllByRole('menuitem')[0], { key: 'Enter' });
    expect(a).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
  it('Escape and Tab close; disabled item does not fire', () => {
    const { trigger } = setup();
    fireEvent.click(trigger);
    fireEvent.click(screen.getByText('Khoá'));
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.keyDown(screen.getAllByRole('menuitem')[0], { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getAllByRole('menuitem')[0], { key: 'Tab' });
    expect(screen.queryByRole('menu')).toBeNull();
  });
  it('typeahead focuses matching item', () => {
    const { trigger } = setup();
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getAllByRole('menuitem')[0], { key: 'x' });
    expect(document.activeElement).toBe(screen.getByText('Xoá'));
  });
});

describe('SplitButton', () => {
  it('primary fires; chevron opens menu', () => {
    const main = vi.fn(); const alt = vi.fn();
    render(<SplitButton label="Cập nhật trạng thái" onClick={main} items={[{ label: 'Hoàn thành', onSelect: alt }]} />);
    fireEvent.click(screen.getByText('Cập nhật trạng thái'));
    expect(main).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Thêm tùy chọn' }));
    fireEvent.click(screen.getByText('Hoàn thành'));
    expect(alt).toHaveBeenCalledOnce();
  });
});

describe('header/footer slots', () => {
  it('SidePanel renders chips and a footer outside the scroll body', () => {
    render(<SidePanel title="T" chips={<span>chip</span>} footer={<button>Lưu</button>}><p>nội dung</p></SidePanel>);
    expect(screen.getByText('chip')).toBeTruthy();
    expect(screen.getByText('nội dung').parentElement?.contains(screen.getByText('Lưu'))).toBe(false);
  });
  it('Modal renders headerActions and chips', () => {
    render(<Modal open onClose={() => {}} title="T" chips={<span>chip</span>} headerActions={<button>act</button>}>x</Modal>);
    expect(screen.getByText('chip')).toBeTruthy();
    expect(screen.getByText('act')).toBeTruthy();
  });
});

describe('computePlacement', () => {
  const vp = { width: 1000, height: 800 };
  const panel = { width: 200, height: 150 };
  it('opens below when there is room', () => {
    expect(computePlacement({ top: 100, left: 50, width: 80, height: 30 }, panel, vp, 'start').side).toBe('bottom');
  });
  it('flips up near the bottom', () => {
    const r = computePlacement({ top: 760, left: 50, width: 80, height: 30 }, panel, vp, 'start');
    expect(r.side).toBe('top');
    expect(r.top).toBe(760 - 150 - 4);
  });
  it('shifts horizontally inside the viewport; end-aligns to the anchor edge', () => {
    expect(computePlacement({ top: 10, left: 950, width: 40, height: 30 }, panel, vp, 'start').left).toBe(1000 - 200 - 8);
    expect(computePlacement({ top: 10, left: 5, width: 40, height: 30 }, panel, vp, 'end').left).toBe(8);
    expect(computePlacement({ top: 10, left: 500, width: 40, height: 30 }, panel, vp, 'end').left).toBe(340);
  });
});

describe('Popover behaviour', () => {
  it('moves focus into a generic popover (first tabbable, else panel) and labels it by its trigger', () => {
    render(<Popover trigger={(p) => <button {...p}>mở</button>}><input aria-label="ô" /></Popover>);
    fireEvent.click(screen.getByText('mở'));
    expect(document.activeElement).toBe(screen.getByLabelText('ô'));
    expect(screen.getByRole('dialog').getAttribute('aria-labelledby')).toBe(screen.getByText('mở').id);
    cleanup();
    render(<Popover label="Tên" trigger={(p) => <button {...p}>mở</button>}><p>x</p></Popover>);
    fireEvent.click(screen.getByText('mở'));
    expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'Tên' }));
  });
  it('initialFocus="none" leaves focus alone', () => {
    render(<Popover initialFocus="none" trigger={(p) => <button {...p}>mở</button>}><input aria-label="ô" /></Popover>);
    const t = screen.getByText('mở'); t.focus(); fireEvent.click(t);
    expect(document.activeElement).toBe(t);
  });
  it('renders in a portal on document.body', () => {
    const { container } = render(<Popover defaultOpen trigger={(p) => <button {...p}>mở</button>}><p>nội</p></Popover>);
    expect(container.contains(screen.getByText('nội'))).toBe(false);
    expect(document.body.contains(screen.getByText('nội'))).toBe(true);
  });
  it('gives unique ids to multiple instances', () => {
    render(<><Popover defaultOpen trigger={(p) => <button {...p}>a</button>}>x</Popover><Popover defaultOpen trigger={(p) => <button {...p}>b</button>}>y</Popover></>);
    const ids = screen.getAllByRole('dialog').map((d) => d.id);
    expect(new Set(ids).size).toBe(2);
  });
  it('controlled: reflects `open` and reports changes without self-closing', () => {
    const on = vi.fn();
    const { rerender } = render(<Popover open={false} onOpenChange={on} trigger={(p) => <button {...p}>mở</button>}>x</Popover>);
    fireEvent.click(screen.getByText('mở'));
    expect(on).toHaveBeenCalledWith(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(<Popover open onOpenChange={on} trigger={(p) => <button {...p}>mở</button>}>x</Popover>);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
  it('removes document/window listeners on unmount', () => {
    const add = vi.spyOn(document, 'addEventListener'); const rem = vi.spyOn(document, 'removeEventListener');
    const wrem = vi.spyOn(window, 'removeEventListener');
    const { unmount } = render(<Popover defaultOpen trigger={(p) => <button {...p}>mở</button>}>x</Popover>);
    const added = add.mock.calls.filter(([t]) => t === 'mousedown' || t === 'touchstart').length;
    expect(added).toBe(2);
    unmount();
    expect(rem.mock.calls.filter(([t]) => t === 'mousedown' || t === 'touchstart').length).toBe(2);
    expect(wrem.mock.calls.some(([t]) => t === 'scroll')).toBe(true);
    expect(wrem.mock.calls.some(([t]) => t === 'resize')).toBe(true);
    vi.restoreAllMocks();
  });
  it('flips upward when the trigger is near the viewport bottom', () => {
    const orig = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const r = this.getAttribute('role') === 'dialog' ? { width: 200, height: 150 } : { width: 80, height: 30 };
      return { ...r, top: this.getAttribute('role') ? 0 : window.innerHeight - 40, left: 20, right: 0, bottom: 0, x: 0, y: 0, toJSON() {} } as DOMRect;
    };
    try {
      render(<Popover trigger={(p) => <button {...p}>mở</button>}>x</Popover>);
      fireEvent.click(screen.getByText('mở'));
      expect(screen.getByRole('dialog').dataset.side).toBe('top');
    } finally { Element.prototype.getBoundingClientRect = orig; }
  });
});

describe('real keyboard (user-event)', () => {
  it('Tab moves between items in a generic popover; Tab closes a Menu', async () => {
    const u = userEvent.setup();
    render(<><Popover trigger={(p) => <button {...p}>mở</button>}><button>một</button><button>hai</button></Popover></>);
    await u.click(screen.getByText('mở'));
    expect(document.activeElement).toBe(screen.getByText('một'));
    await u.tab();
    expect(document.activeElement).toBe(screen.getByText('hai'));
    await u.tab({ shift: true });
    expect(document.activeElement).toBe(screen.getByText('một'));
    cleanup();
    render(<><Menu label="M" items={[{ label: 'A', onSelect: () => {} }]} /><button>sau</button></>);
    await u.click(screen.getByRole('button', { name: 'M' }));
    await u.keyboard('{ArrowDown}');
    await u.tab();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(screen.getByText('sau'));
  });
  it('keyboard opens a Menu from the trigger and selects with Enter', async () => {
    const u = userEvent.setup(); const a = vi.fn();
    render(<Menu label="M" items={[{ label: 'A', onSelect: a }, { label: 'B', onSelect: () => {} }]} />);
    await u.tab();
    await u.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByText('A'));
    await u.keyboard('{ArrowDown}{ArrowUp}{Enter}');
    expect(a).toHaveBeenCalledOnce();
  });
});

describe('portalled menu inside a Drawer', () => {
  function Host({ onSel }: { onSel: () => void }) {
    const [open, setOpen] = useState(true);
    return <Drawer open={open} onClose={() => setOpen(false)} title="D" footer={<SplitButton label="Cập nhật" onClick={() => {}} items={[{ label: 'Hoàn thành', onSelect: onSel }]} />}><input aria-label="ô" /></Drawer>;
  }
  it('stays operable: focus is not stolen, Escape closes only the menu, selection works', async () => {
    const u = userEvent.setup(); const sel = vi.fn();
    render(<Host onSel={sel} />);
    const chevron = screen.getByRole('button', { name: 'Thêm tùy chọn' });
    await u.click(chevron);
    const item = screen.getByRole('menuitem');
    expect(document.activeElement).toBe(item);
    expect(screen.getByRole('dialog', { name: 'D' }).contains(item)).toBe(false);
    await u.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'D' })).toBeTruthy();
    expect(document.activeElement).toBe(chevron);
    await u.keyboard('{Enter}');
    await u.keyboard('{Enter}');
    expect(sel).toHaveBeenCalledOnce();
    expect(screen.getByRole('dialog', { name: 'D' })).toBeTruthy();
  });
  it('Tab out of the menu is not swallowed by the dialog trap', async () => {
    const u = userEvent.setup();
    render(<Host onSel={() => {}} />);
    await u.click(screen.getByRole('button', { name: 'Thêm tùy chọn' }));
    await u.tab();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'D' }).contains(document.activeElement)).toBe(true);
  });
});

describe('generic Popover inside a Drawer', () => {
  function Host() {
    const [open, setOpen] = useState(true);
    return (
      <>
        <button>nền</button>
        <Drawer open={open} onClose={() => setOpen(false)} title="D">
          <input aria-label="trước" />
          <Popover trigger={(p) => <button {...p}>mở</button>}><button>một</button><button>hai</button></Popover>
          <input aria-label="sau" />
        </Drawer>
      </>
    );
  }
  const inDrawer = () => screen.getByRole('dialog', { name: 'D' }).contains(document.activeElement);
  it('Tab past the last control closes the popover and stays inside the drawer', async () => {
    const u = userEvent.setup(); render(<Host />);
    await u.click(screen.getByText('mở'));
    expect(document.activeElement).toBe(screen.getByText('một'));
    await u.tab();
    expect(document.activeElement).toBe(screen.getByText('hai'));
    await u.tab();
    expect(screen.queryByText('một')).toBeNull();
    expect(inDrawer()).toBe(true);
    expect(document.activeElement).not.toBe(screen.getByText('nền'));
  });
  it('Shift+Tab before the first control closes it and stays inside the drawer', async () => {
    const u = userEvent.setup(); render(<Host />);
    await u.click(screen.getByText('mở'));
    await u.tab({ shift: true });
    expect(screen.queryByText('một')).toBeNull();
    expect(inDrawer()).toBe(true);
    expect(document.activeElement).not.toBe(screen.getByText('nền'));
  });
  it('Escape on the trigger closes only the popover (initialFocus="none"), standalone and in a drawer', async () => {
    const u = userEvent.setup();
    render(<Popover initialFocus="none" trigger={(p) => <button {...p}>mở</button>}>x</Popover>);
    await u.click(screen.getByText('mở'));
    expect(document.activeElement).toBe(screen.getByText('mở'));
    await u.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByText('mở'));
    cleanup();
    const onClose = vi.fn();
    render(<Drawer open onClose={onClose} title="D"><Popover initialFocus="none" trigger={(p) => <button {...p}>mở</button>}>x</Popover></Drawer>);
    await u.click(screen.getByText('mở'));
    await u.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'mở' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'D' })).toBeTruthy();
    expect(onClose).toHaveBeenCalledTimes(0);
    expect(document.activeElement).toBe(screen.getByText('mở'));
  });
});

describe('footer geometry', () => {
  it('SidePanel: column layout, scrolling body, footer is a sibling outside it', () => {
    render(<SidePanel title="T" footer={<button>Lưu</button>}><p>nội dung</p></SidePanel>);
    const aside = screen.getByRole('complementary');
    const body = screen.getByText('nội dung').parentElement as HTMLElement;
    const foot = screen.getByText('Lưu').parentElement as HTMLElement;
    expect(aside.className).toContain('flex-col');
    expect(body.className).toMatch(/overflow-y-auto/);
    expect(body.className).toMatch(/min-h-0/);
    expect(body.className).toMatch(/flex-1/);
    expect(foot.tagName).toBe('FOOTER');
    expect(foot.parentElement).toBe(aside);
    expect(body.contains(foot)).toBe(false);
  });
  it('Drawer: panel is flex-col with max height; body scrolls, footer outside it', () => {
    render(<Drawer open onClose={() => {}} title="T" footer={<button>Lưu</button>}><p>nội dung</p></Drawer>);
    const panel = screen.getByRole('dialog');
    const body = screen.getByText('nội dung').parentElement as HTMLElement;
    expect(panel.className).toMatch(/flex-col/);
    expect(panel.className).toMatch(/max-h-full/);
    expect(body.className).toMatch(/overflow-y-auto/);
    expect(body.contains(screen.getByText('Lưu'))).toBe(false);
    expect(screen.getByText('Lưu').parentElement?.parentElement).toBe(panel);
  });
});
