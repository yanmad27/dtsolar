// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CustomerPermission } from '@dt/shared';
import { Badge, Can, Card, ComboChart, DataTable, LinkButton, Select, StatCard, StatusBadge, Text, chartFormat, comboTooltipFormatter, hasPermission, usePermission } from '@/core';

let perms: string[] = [CustomerPermission.WRITE];
vi.mock('@/lib/api/auth', () => ({ useAuth: () => ({ user: { permissions: perms } }) }));
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
afterEach(cleanup);

function Probe() { return <span>{usePermission(CustomerPermission.WRITE) ? 'yes' : 'no'}</span>; }

describe('UI core gaps (#27)', () => {
  it('1: permissions accept feature codes', () => {
    expect(hasPermission([CustomerPermission.READ], CustomerPermission.READ)).toBe(true);
    expect(hasPermission([CustomerPermission.READ], CustomerPermission.WRITE)).toBe(false);
    render(<><Probe /><Can permission={CustomerPermission.WRITE}>cho-phép</Can></>);
    expect(screen.getByText('yes')).toBeTruthy();
    expect(screen.getByText('cho-phép')).toBeTruthy();
    cleanup();
    perms = [];
    render(<Can permission={[CustomerPermission.WRITE]} fallback="không">x</Can>);
    expect(screen.getByText('không')).toBeTruthy();
  });

  it('2: StatCard absolute delta', () => {
    render(<StatCard label="KH" value="10" deltaAbs={3} deltaLabel="trong 7 ngày qua" />);
    expect(screen.getByText(/\+3/)).toBeTruthy();
    expect(screen.getByText('trong 7 ngày qua')).toBeTruthy();
    cleanup();
    render(<StatCard label="KH" value="10" deltaAbs={0} />);
    expect(screen.getByText('—')).toBeTruthy();
  });

  it('3: short date tick and combo chart title/axes', () => {
    expect(chartFormat.x('2026-03-01', 'date', true)).toBe('01/03');
    expect(chartFormat.x('2026-03-01', 'date')).toBe('01/03/2026');
    const { container } = render(<ComboChart title="Sản lượng và PR" xKey="d" data={[{ d: '2026-03-01', e: 1, p: 80 }]} bars={[{ key: 'e', label: 'E' }]} lines={[{ key: 'p', label: 'PR' }]} barUnit="MWh" lineUnit="%" />);
    expect(container.querySelector('figure')?.getAttribute('aria-label')).toBe('Sản lượng và PR');
    expect(screen.getByText('(MWh / %)')).toBeTruthy();
  });

  it('4: LinkButton renders a link; Card highlight tint', () => {
    render(<LinkButton href="/sites/1/monitoring" variant="ghost">Xem</LinkButton>);
    const a = screen.getByRole('link', { name: 'Xem' });
    expect(a.getAttribute('href')).toBe('/sites/1/monitoring');
    cleanup();
    const { container } = render(<><Card tone="highlight" title="AI">a</Card><Card title="B">b</Card></>);
    const [hi, plain] = Array.from(container.querySelectorAll('section'));
    expect(hi.className).toContain('bg-brand-50');
    expect(plain.className).not.toContain('bg-brand-50');
  });

  it('5: badges do not wrap; numeric columns right-align', () => {
    render(<><Badge>Đang hoạt động</Badge><StatusBadge kind="severity" value="cao" /></>);
    expect(screen.getByText('Đang hoạt động').className).toContain('whitespace-nowrap');
    cleanup();
    render(<DataTable caption="t" columns={[{ key: 'n', header: 'Số', align: 'right' }]} rows={[{ n: 5 }]} rowKey={() => 'a'} />);
    expect(screen.getByRole('columnheader', { name: 'Số' }).className).toContain('text-right');
    expect(screen.getByText('5').className).toContain('text-right');
  });

  it('6: Select placeholder={false} has no empty option; default unchanged', () => {
    render(<Select id="s" label="Loại" placeholder={false} required options={[{ value: 'a', label: 'A' }]} defaultValue="a" />);
    expect(screen.getAllByRole('option')).toHaveLength(1);
    cleanup();
    render(<Select id="s" label="Loại" options={[{ value: 'a', label: 'A' }]} />);
    expect(screen.getAllByRole('option')).toHaveLength(2);
  });

  it('7: Text variants replace screen-local typography', () => {
    render(<><Text variant="headline">Tiêu đề</Text><Text lead="Khuyến nghị:">Kiểm tra</Text></>);
    expect(screen.getByText('Tiêu đề').className).toContain('font-semibold');
    expect(screen.getByText('Khuyến nghị:').tagName).toBe('B');
  });

  it('1b: misspelled permission codes do not compile', () => {
    // @ts-expect-error typo in a plain string must not satisfy the registered type
    hasPermission([], 'customers:wriet');
    // @ts-expect-error plain string literal is not a registered permission
    hasPermission([], 'customers:write');
    expect(hasPermission(['customers:write'], CustomerPermission.WRITE)).toBe(true);
  });

  it('6b: placeholder={false} never silently selects the first option', () => {
    const onChange = vi.fn();
    const opts = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }];
    for (const value of ['', 'zzz']) {
      render(<Select id="s" label="Loại" placeholder={false} options={opts} value={value} onChange={onChange} />);
      const sel = screen.getByLabelText('Loại') as HTMLSelectElement;
      expect(sel.value).toBe(value);
      expect(sel.selectedOptions[0].disabled).toBe(true);
      cleanup();
    }
    expect(onChange).not.toHaveBeenCalled();
    render(<Select id="s" label="Loại" placeholder={false} options={opts} value="b" onChange={onChange} />);
    expect(screen.getAllByRole('option', { hidden: true })).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Loại'), { target: { value: 'a' } });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('3b: ComboChart labels axes and formats tooltip per series unit', () => {
    const f = comboTooltipFormatter([{ key: 'e', label: 'E' }], [{ key: 'p', label: 'PR' }], 'MWh', '%');
    expect(f(12.5, 'E', { dataKey: 'e' })).toBe('12,50 MWh');
    expect(f(80, 'PR', { dataKey: 'p' })).toBe('80 %');
    expect(f(1, 'x', { dataKey: 'other' })).toBe('1');
  });
});
