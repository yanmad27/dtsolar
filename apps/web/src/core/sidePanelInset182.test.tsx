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
      expect(r.style.marginLeft).toBe('16px');
      expect(r.style.marginRight).toBe('16px');
    }
    expect(rules[0].previousElementSibling!.tagName).toBe('HEADER');
    expect(rules[1].nextElementSibling!.tagName).toBe('FOOTER');
  });
});
