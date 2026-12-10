// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Users } from 'lucide-react';
import { Badge, Card, DataTable, FilterBar, Input, StatCard, StatusBadge } from '@/core';

afterEach(cleanup);
const rows = [{ id: '1', n: 'A', c: 12 }, { id: '2', n: 'B', c: 5 }];

describe('core parity #168', () => {
  it('Badge: dark text is opt-in; hollow-dot replaces the icon', () => {
    expect(html(<Badge tone="success">x</Badge>)).toContain('text-brand-700');
    const dark = html(<Badge tone="success" dark>x</Badge>);
    expect(dark).toContain('text-[#002400]');
    expect(dark).not.toContain('text-brand-700');
    const hollow = html(<StatusBadge kind="customerStatus" value="tam_ngung" icon="hollow-dot" />);
    expect(hollow).toContain('border-[1.5px]');
    expect(hollow).toContain('Tạm ngừng');
    expect(html(<StatusBadge kind="customerStatus" value="tam_ngung" />)).not.toContain('border-[1.5px]');
  });
  it('StatCard: tile/value/solid/glyph props are opt-in; default unchanged', () => {
    const def = html(<StatCard label="L" value="1" delta={1} icon={<Users />} />);
    expect(def).toContain('h-11 w-11');
    expect(def).toContain('text-[1.75rem]');
    const big = html(<StatCard label="L" value="1" delta={1} icon={<Users />} tileSize={60} valueSize={32} solidIcon deltaGlyphSize={11} />);
    expect(big).toContain('width:60px;height:60px');
    expect(big).toContain('font-size:32px');
    expect(big).toContain('[&amp;&gt;svg]:fill-current');
    expect(big).toContain('font-size:11px');
  });
  it('DataTable: centred column, 46px header band (compact), bordered pager numbers, bigger chevrons, navy reset link', () => {
    const view = render(<DataTable caption="t" density="compact" chevron pageSize={1} columns={[{ key: 'n', header: 'Tên' }, { key: 'c', header: 'Số', align: 'center' }]} rows={rows} rowKey={(r) => r.id} filters={<FilterBar onReset={() => {}}><span /></FilterBar>} />);
    expect(screen.getByRole('columnheader', { name: 'Số' }).className).toContain('text-center');
    expect(screen.getByRole('columnheader', { name: 'Tên' }).className).toContain('py-[13px]');
    expect(screen.getByRole('button', { name: 'Trang 2' }).className).toContain('border-line');
    expect(view.container.querySelector('tbody svg')?.getAttribute('class')).toContain('h-5 w-5');
    expect(screen.getByRole('button', { name: 'Đặt lại bộ lọc' }).className).toContain('text-[#001343]');
  });
  it('Input type=number: stepper glyph buttons drive stepUp/stepDown and fire onChange', () => {
    const onChange = vi.fn();
    render(<Input id="n" label="Số lượng inverter" type="number" min={1} step={1} defaultValue={10} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tăng' }));
    expect((screen.getByLabelText('Số lượng inverter') as HTMLInputElement).value).toBe('11');
    fireEvent.click(screen.getByRole('button', { name: 'Giảm' }));
    expect((screen.getByLabelText('Số lượng inverter') as HTMLInputElement).value).toBe('10');
    expect(onChange).toHaveBeenCalledTimes(2);
    cleanup();
    render(<Input id="t" label="Tên" />);
    expect(screen.queryByRole('button', { name: 'Tăng' })).toBeNull();
  });
  it('Card headerDivider stays opt-in', () => {
    expect(html(<Card title="T" headerDivider>x</Card>)).toContain('border-b');
    expect(html(<Card title="T">x</Card>)).not.toContain('border-b');
  });
});
