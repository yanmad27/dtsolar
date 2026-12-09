// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DatePicker } from '@/core';
import { TopBar } from './layout/TopBar';

afterEach(cleanup);
const HIDE = '[&::-webkit-calendar-picker-indicator]:hidden';

describe('bell badge (#136)', () => {
  it('is a 20px circle with 12px bold digit and keeps the aria count', () => {
    render(<TopBar onLogout={() => {}} bell={{ count: 3 }} />);
    const b = screen.getByTestId('bell-badge');
    expect(b.className).toContain('h-5');
    expect(b.className).toContain('min-w-5');
    expect(b.className).toContain('text-xs');
    expect(b.className).toContain('font-bold');
    expect(b.textContent).toBe('3');
    expect(screen.getByRole('button', { name: 'Thông báo (3 chưa đọc)' })).toBeTruthy();
  });
  it('shows 9+ overflow and hides at 0', () => {
    const { rerender } = render(<TopBar onLogout={() => {}} bell={{ count: 12 }} />);
    expect(screen.getByTestId('bell-badge').textContent).toBe('9+');
    rerender(<TopBar onLogout={() => {}} bell={{ count: 0 }} />);
    expect(screen.queryByTestId('bell-badge')).toBeNull();
  });
});

describe('DatePicker native glyph (#136)', () => {
  const native = (c: HTMLElement) => c.querySelector('[data-native-date]') as HTMLInputElement;
  it('hides the native indicator only with triggerInField', () => {
    const a = render(<DatePicker id="a" label="A" value="" onChange={() => {}} triggerInField />);
    expect(native(a.container).className).toContain(HIDE);
    cleanup();
    const b = render(<DatePicker id="b" label="B" value="" onChange={() => {}} />);
    expect(native(b.container).className).not.toContain(HIDE);
  });
  it('in-field trigger has no visible glyph; default keeps it', () => {
    const a = render(<DatePicker id="a" label="A" value="" onChange={() => {}} triggerInField />);
    expect(a.getByRole('button', { name: 'Mở lịch' }).textContent).toBe('');
    cleanup();
    const b = render(<DatePicker id="b" label="B" value="" onChange={() => {}} />);
    expect(b.getByRole('button', { name: 'Mở lịch' }).textContent).toBe('📅');
  });
  const trigger = () => screen.getByRole('button', { name: 'Mở lịch' });
  it('showPicker present: called', () => {
    const { container } = render(<DatePicker id="c" label="C" value="" onChange={() => {}} triggerInField />);
    const n = native(container); n.showPicker = vi.fn();
    fireEvent.click(trigger());
    expect(n.showPicker).toHaveBeenCalledTimes(1);
  });
  it('showPicker missing or throwing: no throw, focus ends on the visible text input, hidden input untouched', () => {
    const { container } = render(<DatePicker id="c" label="C" value="" onChange={() => {}} triggerInField />);
    const n = native(container);
    const click = vi.spyOn(n, 'click');
    (n as { showPicker?: unknown }).showPicker = undefined;
    expect(() => fireEvent.click(trigger())).not.toThrow();
    expect(document.activeElement).toBe(container.querySelector('#c'));
    (document.activeElement as HTMLElement).blur();
    n.showPicker = vi.fn(() => { throw new Error('x'); });
    expect(() => fireEvent.click(trigger())).not.toThrow();
    expect(document.activeElement).toBe(container.querySelector('#c'));
    expect(click).not.toHaveBeenCalled();
  });
  it('default path: missing showPicker is a silent no-op (unchanged)', () => {
    const { container } = render(<DatePicker id="c" label="C" value="" onChange={() => {}} />);
    (native(container) as { showPicker?: unknown }).showPicker = undefined;
    expect(() => fireEvent.click(trigger())).not.toThrow();
    expect(document.activeElement).not.toBe(container.querySelector('#c'));
  });
  it('trigger is a native button: Enter and Space activate it', async () => {
    const { container } = render(<DatePicker id="c" label="C" value="" onChange={() => {}} triggerInField />);
    const n = native(container); n.showPicker = vi.fn();
    const user = userEvent.setup();
    trigger().focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(n.showPicker).toHaveBeenCalledTimes(2);
  });
  it('manual typing still commits the ISO value', () => {
    const onChange = vi.fn();
    const { container } = render(<DatePicker id="c" label="C" value="" onChange={onChange} triggerInField />);
    fireEvent.change(container.querySelector('#c') as HTMLInputElement, { target: { value: '05012026' } });
    expect(onChange).toHaveBeenLastCalledWith('2026-01-05');
  });
});
