// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Badge, Button, DataTable, Stepper, StatusBadge } from '@/core';

afterEach(cleanup);
const rows = Array.from({ length: 12 }, (_, i) => ({ id: String(i), n: `r${i}` }));
const table = (extra: object = {}) => <DataTable caption="t" columns={[{ key: 'n', header: 'Tên' }]} rows={rows} rowKey={(r) => r.id} pageSizeOptions={[8, 20]} {...extra} />;
const steps = [{ label: 'Mới tạo', state: 'done' as const }, { label: 'Chờ xác nhận', state: 'todo' as const, at: '—' }];

describe('core parity #140', () => {
  it('Badge lg: px-3 py-1.5 text-sm; md/sm unchanged', () => {
    expect(html(<Badge size="lg">Cao</Badge>)).toContain('px-3 py-1.5 text-sm');
    expect(html(<StatusBadge kind="severity" value="high" size="lg" />)).toContain('py-1.5');
    expect(html(<Badge>x</Badge>)).toContain('px-2.5 py-0.5 text-xs');
    expect(html(<Badge size="sm">x</Badge>)).toContain('text-[11px]');
  });
  it('pageSizeLabel: visible label names a plain-number select; default keeps "8 / trang"', () => {
    render(table({ pageSizeLabel: 'Số dòng/trang' }));
    const sel = screen.getByLabelText('Số dòng/trang') as HTMLSelectElement;
    expect(sel.tagName).toBe('SELECT');
    expect([...sel.options].map((o) => o.textContent)).toEqual(['8', '20']);
    fireEvent.change(sel, { target: { value: '20' } });
    expect(sel.value).toBe('20');
    expect(screen.queryByLabelText('Số dòng mỗi trang')).toBeNull();
    cleanup();
    render(table());
    const d = screen.getByLabelText('Số dòng mỗi trang') as HTMLSelectElement;
    expect([...d.options].map((o) => o.textContent)).toEqual(['8 / trang', '20 / trang']);
    expect(screen.queryByText('Số dòng/trang')).toBeNull();
  });
  it('pageSizeLabel works with position after', () => {
    render(table({ pageSizeLabel: 'Số dòng/trang', pageSizePosition: 'after' }));
    expect(screen.getByLabelText('Số dòng/trang')).toBeTruthy();
  });
  it('Button sm is nowrap; md unchanged', () => {
    expect(html(<Button size="sm">Chạy phát hiện</Button>)).toContain('whitespace-nowrap');
    expect(html(<Button>Lưu</Button>)).not.toContain('whitespace-nowrap');
  });
  it('Stepper compact: nowrap 11px labels, 24px circles; default unchanged', () => {
    const c = html(<Stepper density="compact" steps={steps} />);
    expect(c).toContain('whitespace-nowrap text-[11px]');
    expect(c).toContain('h-6 w-6');
    const d = html(<Stepper steps={steps} />);
    expect(d).toContain('h-7 w-7');
    expect(d).not.toContain('whitespace-nowrap');
  });
});

describe('Badge chip (#148)', () => {
  it('chip = 13px medium (slimmer, #168); sm stays 11px medium', () => {
    expect(html(<Badge size="chip">x</Badge>)).toContain('text-[13px] font-medium');
    const sm = html(<Badge size="sm">x</Badge>);
    expect(sm).toContain('text-[11px] font-medium');
    expect(sm).not.toContain('font-semibold');
  });
});
