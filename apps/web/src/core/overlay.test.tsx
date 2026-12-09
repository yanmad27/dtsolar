// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Menu, Modal, Popover, SidePanel, SplitButton } from '@/core';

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
