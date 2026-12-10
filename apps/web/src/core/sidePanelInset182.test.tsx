// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { SidePanel } from '@/core';

afterEach(cleanup);
const set = (el: Element) => [...el.classList].sort().join(' ');

describe('SidePanel dividerInset (#182)', () => {
  it('default: full-width header/footer borders, no extra rule elements (unchanged)', () => {
    const { container } = render(<SidePanel title="T" footer={<button>Lưu</button>}><p>x</p></SidePanel>);
    expect(set(container.querySelector('header')!)).toBe(set(Object.assign(document.createElement('i'), { className: 'flex items-start justify-between gap-2 border-b border-line p-4' })));
    expect(set(container.querySelector('footer')!)).toBe(set(Object.assign(document.createElement('i'), { className: 'flex justify-end gap-2 border-t border-line px-4 py-3' })));
    expect(screen.queryByTestId('sidepanel-divider')).toBeNull();
  });

  it('dividerInset=0 behaves as the default', () => {
    render(<SidePanel title="T" dividerInset={0}><p>x</p></SidePanel>);
    expect(screen.queryByTestId('sidepanel-divider')).toBeNull();
  });

  it('dividerInset=16: borders replaced by 1px rules inset 16px each side', () => {
    const { container } = render(<SidePanel title="T" dividerInset={16} footer={<button>Lưu</button>}><p>x</p></SidePanel>);
    expect(container.querySelector('header')!.className).not.toMatch(/border-b/);
    expect(container.querySelector('footer')!.className).not.toMatch(/border-t/);
    const rules = screen.getAllByTestId('sidepanel-divider');
    expect(rules).toHaveLength(2);
    for (const r of rules) {
      expect(r.className).toMatch(/\bh-px\b/);
      expect(r.className).toMatch(/\bbg-line\/60\b/);
      expect(r.style.marginLeft).toBe('min(16px, 50%)');
      expect(r.style.marginRight).toBe('min(16px, 50%)');
    }
    expect(rules[0].previousElementSibling!.tagName).toBe('HEADER');
    expect(rules[1].nextElementSibling!.tagName).toBe('FOOTER');
  });
});

describe('SidePanel dividerInset robustness (#182)', () => {
  it.each([NaN, Infinity, -Infinity, -4])('non-finite/negative %s gives the default', (v) => {
    const { container } = render(<SidePanel title="T" dividerInset={v} footer={<b>f</b>}><p>x</p></SidePanel>);
    expect(screen.queryByTestId('sidepanel-divider')).toBeNull();
    expect(container.querySelector('header')!.className).toMatch(/border-b/);
    expect(container.querySelector('footer')!.className).toMatch(/border-t/);
  });

  it('oversized inset is capped per side at 50% so the rule cannot overflow', () => {
    render(<SidePanel title="T" dividerInset={1000}><p>x</p></SidePanel>);
    const r = screen.getByTestId('sidepanel-divider');
    const attr = r.getAttribute('style') ?? '';
    expect(attr).toContain('min(1000px, 50%)');
    expect(attr).not.toMatch(/margin-(left|right):\s*1000px/);
  });
});
