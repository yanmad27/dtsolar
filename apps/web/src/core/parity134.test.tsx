// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { Checklist, DataTable, Kanban, PageHeader, StatCard } from '@/core';

afterEach(cleanup);
const items = [{ id: 'a', label: 'Xong', checked: true }, { id: 'b', label: 'Chưa', checked: false }];
const cols = [{ key: 'n', header: 'Tên' }];
const table = (extra: object) => html(<DataTable caption="t" columns={cols} rows={[{ id: '1', n: 'A' }]} rowKey={(r) => r.id} rowActions={() => <i />} {...extra} />);

describe('parity scale #134', () => {
  it('page title token is the design 33px/800 (re-measured #148)', () => {
    expect(html(<PageHeader title="X" />)).toContain('var(--text-page-title)');
    const css = readFileSync(join(process.cwd(), 'src/core/tokens.css'), 'utf8');
    expect(css).toMatch(/--text-page-title:\s*1.9375rem\s*;/); // 31px (#168)/800 renders the design's 381px title ink (#148, 07-dashboard)
  });
  it('DataTable compact: px-1.5 py-[9px] cells, nowrap custom actions header; default unchanged', () => {
    const c = table({ density: 'compact', rowActionsHeader: 'Hành động' });
    expect(c).toContain('px-1.5 py-[9px]');
    expect(c).toMatch(/whitespace-nowrap[^>]*>Hành động/);
    const d = table({});
    expect(d).toContain('px-3 py-2');
    expect(d).not.toContain('whitespace-nowrap');
  });
  it('StatCard compact: one-line delta with title; default wraps', () => {
    const p = { label: 'Phiếu mở', value: '24', delta: 14.3, deltaAbs: 3, deltaLabel: 'so với 7 ngày trước' };
    const c = html(<StatCard {...p} density="compact" />);
    expect(c).toContain('flex-nowrap');
    expect(c).toContain('text-[11px]');
    expect(c).toContain('title="+3 (+14,3%) so với 7 ngày trước"');
    const d = html(<StatCard {...p} />);
    expect(d).toContain('flex-wrap');
    expect(d).not.toContain('title=');
  });
  it('Checklist strikeDone defaults to true, false drops line-through', () => {
    const a = render(<Checklist items={items} />);
    expect(a.getByText('Xong').className).toContain('line-through');
    cleanup();
    const b = render(<Checklist items={items} strikeDone={false} />);
    expect(b.getByText('Xong').className).not.toContain('line-through');
  });
  it('Kanban compact tightens gap and list padding; default unchanged', () => {
    const mount = (density?: 'compact') => {
      const { container } = render(<Kanban density={density} columns={[{ id: 'c', title: 'C', count: 1, items: [{ id: 'x' }] }]} cardKey={(i) => i.id} renderCard={() => <b />} cardLabel={() => 'm'} />);
      const root = container.firstElementChild as HTMLElement;
      const tokens = (el: Element | null) => (el?.getAttribute('class') ?? '').split(/\s+/);
      const out = { root: tokens(root), list: tokens(container.querySelector('ul')) };
      cleanup();
      return out;
    };
    const c = mount('compact');
    expect(c.root).toContain('gap-2'); expect(c.root).not.toContain('gap-3');
    expect(c.list).toContain('px-1.5'); expect(c.list).not.toContain('px-2');
    const d = mount();
    expect(d.root).toContain('gap-3'); expect(d.root).not.toContain('gap-2');
    expect(d.list).toContain('px-2'); expect(d.list).not.toContain('px-1.5');
  });

  it('Checklist boxSize, muteDone and titleStyle are opt-in', () => {
    const a = render(<Checklist title="T" items={[{ id: '1', label: 'Xong', checked: true }]} />);
    expect(a.container.querySelector('input')?.className).toContain('size-4');
    expect(a.container.querySelector('label')?.className).toContain('text-muted');
    a.unmount();
    const b = render(<Checklist title="T" items={[{ id: '1', label: 'Xong', checked: true }]} boxSize={18} muteDone={false} strikeDone={false} titleStyle="strong" />);
    expect((b.container.querySelector('input') as HTMLElement).style.width).toBe('18px');
    expect(b.container.querySelector('label')?.className).not.toContain('text-muted');
    expect(b.container.querySelector('[role=group] > div')?.className).toContain('font-bold');
    expect(b.getByRole('checkbox', { name: 'Xong' })).toBeTruthy();
  });
});
