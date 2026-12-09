// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PAGE_SIZE_DEFAULT, normalizePageSize, pageRange, pageWindow, TABLE_PAGE_SIZES } from '@dt/shared';
import { Badge, DataTable, FilterBar } from '@/core';

afterEach(cleanup);

describe('shared pagination contract', () => {
  it('pageWindow: all pages when ≤7, ellipsis otherwise', () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(pageWindow(1, 13)).toEqual([1, 2, 3, 4, 5, 'ellipsis', 13]);
    expect(pageWindow(4, 13)).toEqual([1, 2, 3, 4, 5, 'ellipsis', 13]);
    expect(pageWindow(7, 13)).toEqual([1, 'ellipsis', 6, 7, 8, 'ellipsis', 13]);
    expect(pageWindow(10, 13)).toEqual([1, 'ellipsis', 9, 10, 11, 12, 13]);
    expect(pageWindow(99, 13)).toEqual([1, 'ellipsis', 9, 10, 11, 12, 13]);
  });
  it('pageRange: a–b maths', () => {
    expect(pageRange(1, 10, 126)).toEqual({ from: 1, to: 10 });
    expect(pageRange(13, 10, 126)).toEqual({ from: 121, to: 126 });
    expect(pageRange(1, 8, 12)).toEqual({ from: 1, to: 8 });
    expect(pageRange(2, 8, 12)).toEqual({ from: 9, to: 12 });
    expect(pageRange(1, 10, 0)).toEqual({ from: 0, to: 0 });
    expect(pageRange(50, 10, 25)).toEqual({ from: 21, to: 25 });
  });
  it('per-table options and normalisation', () => {
    expect(TABLE_PAGE_SIZES.alerts).toEqual({ default: 8, options: [8, 20, 50] });
    expect(TABLE_PAGE_SIZES.customers.options).toEqual([10, 20, 50]);
    expect(normalizePageSize(20, TABLE_PAGE_SIZES.alerts.options)).toBe(20);
    expect(normalizePageSize(10, TABLE_PAGE_SIZES.alerts.options)).toBe(8);
    expect(normalizePageSize(NaN, [10, 20])).toBe(10);
    expect(normalizePageSize(0, [0, 20])).toBe(20);
    expect(normalizePageSize(101, [101, 1.5, 20])).toBe(20);
    expect(normalizePageSize(1.5, [1.5, 101, NaN])).toBe(PAGE_SIZE_DEFAULT);
    expect(normalizePageSize(5, [])).toBe(PAGE_SIZE_DEFAULT);
  });
});

type R = { id: string; n: string };
const mk = (c: number): R[] => Array.from({ length: c }, (_, i) => ({ id: `${i + 1}`, n: `Tên ${String(i + 1).padStart(2, '0')}` }));
const cols = [{ key: 'n', header: 'Tên', sortable: true }];
const base = { caption: 'c', columns: cols, rowKey: (r: R) => r.id };

describe('DataTable footer', () => {
  it('shows range, noun, numbered pages and navigates', () => {
    render(<DataTable {...base} rows={mk(126)} pageSize={10} noun="khách hàng" />);
    expect(screen.getByText('Hiển thị 1 – 10 trên 126 khách hàng')).toBeTruthy();
    expect(screen.getByLabelText('Trang 1').getAttribute('aria-current')).toBe('page');
    fireEvent.click(screen.getByLabelText('Trang 3'));
    expect(screen.getByText('Hiển thị 21 – 30 trên 126 khách hàng')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Trang sau'));
    expect(screen.getByText('Hiển thị 31 – 40 trên 126 khách hàng')).toBeTruthy();
    expect(screen.getByLabelText('Trang trước')).toBeTruthy();
  });
  it('rows-per-page select changes size and resets to page 1', () => {
    const onSize = vi.fn();
    render(<DataTable {...base} rows={mk(30)} pageSize={8} pageSizeOptions={[8, 20, 50]} onPageSizeChange={onSize} />);
    fireEvent.click(screen.getByLabelText('Trang 2'));
    const sel = screen.getByLabelText('Số dòng mỗi trang') as HTMLSelectElement;
    expect([...sel.options].map((o) => o.text)).toEqual(['8 / trang', '20 / trang', '50 / trang']);
    fireEvent.change(sel, { target: { value: '20' } });
    expect(onSize).toHaveBeenCalledWith(20);
  });
  it('uncontrolled rows-per-page keeps the choice itself', () => {
    render(<DataTable {...base} rows={mk(30)} pageSizeOptions={[10, 20, 50]} />);
    fireEvent.change(screen.getByLabelText('Số dòng mỗi trang'), { target: { value: '20' } });
    expect(screen.getByText(/Hiển thị 1 – 20 trên 30 dòng/)).toBeTruthy();
  });
  it('callback-only (no pageSize prop) still changes the size locally', () => {
    const onSize = vi.fn();
    render(<DataTable {...base} rows={mk(30)} pageSizeOptions={[10, 20]} onPageSizeChange={onSize} />);
    fireEvent.change(screen.getByLabelText('Số dòng mỗi trang'), { target: { value: '20' } });
    expect(onSize).toHaveBeenCalledWith(20);
    expect(screen.getByText(/Hiển thị 1 – 20 trên 30/)).toBeTruthy();
  });
  it('external pageSize change resets to page 1; size select precedes nav by default, no first/last buttons', () => {
    const { rerender } = render(<DataTable {...base} rows={mk(60)} pageSize={10} pageSizeOptions={[10, 20]} />);
    fireEvent.click(screen.getByLabelText('Trang 3'));
    rerender(<DataTable {...base} rows={mk(60)} pageSize={20} pageSizeOptions={[10, 20]} />);
    expect(screen.getByText(/Hiển thị 1 – 20 trên 60/)).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Phân trang' });
    expect(screen.queryByLabelText('Trang đầu')).toBeNull();
    expect(nav.querySelector('select')!.compareDocumentPosition(screen.getByLabelText('Trang trước')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    rerender(<DataTable {...base} rows={mk(60)} pageSize={20} pageSizeOptions={[10, 20]} pageSizePosition="after" />);
    expect(screen.getByLabelText('Trang trước').compareDocumentPosition(nav.querySelector('select')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('external pageSize change wins over a locally chosen size and resets the page', () => {
    const { rerender } = render(<DataTable {...base} rows={mk(120)} pageSize={10} pageSizeOptions={[10, 20, 50]} />);
    fireEvent.change(screen.getByLabelText('Số dòng mỗi trang'), { target: { value: '20' } });
    fireEvent.click(screen.getByLabelText('Trang 2'));
    expect(screen.getByText(/Hiển thị 21 – 40/)).toBeTruthy();
    rerender(<DataTable {...base} rows={mk(120)} pageSize={50} pageSizeOptions={[10, 20, 50]} />);
    expect(screen.getByText(/Hiển thị 1 – 50 trên 120/)).toBeTruthy();
  });
  it('size change emits exactly one onPageChange(1) even when the old page is out of range', () => {
    const onPageChange = vi.fn();
    const props = { ...base, rows: mk(10), pageSizeOptions: [10, 50], onPageChange };
    const { rerender } = render(<DataTable {...props} total={100} page={5} pageSize={10} />);
    expect(onPageChange).not.toHaveBeenCalled();
    rerender(<DataTable {...props} total={100} page={5} pageSize={50} />); // 2 pages: page 5 now out of range
    expect(onPageChange).toHaveBeenCalledTimes(1);
    expect(onPageChange).toHaveBeenCalledWith(1);
    rerender(<DataTable {...props} total={100} page={1} pageSize={50} />);
    expect(onPageChange).toHaveBeenCalledTimes(1);
  });
  it('selected rows draw no second divider: adjacent selection has transparent shared border', () => {
    render(<DataTable {...base} rows={mk(3)} selectable selectedKeys={['1', '2']} />);
    const rows = screen.getAllByRole('row');
    expect(rows[2].querySelector('td')!.className).toContain('border-transparent');
    expect(rows[3].querySelector('td')!.className).toContain('border-transparent');
  });
  it('no footer when total is 0', () => {
    render(<DataTable {...base} rows={[]} total={0} pageSizeOptions={[10]} />);
    expect(screen.queryByRole('navigation', { name: 'Phân trang' })).toBeNull();
  });
  it('legacy callers: no footer when everything fits and no options', () => {
    render(<DataTable {...base} rows={mk(3)} />);
    expect(screen.queryByRole('navigation', { name: 'Phân trang' })).toBeNull();
  });
});

describe('DataTable sort', () => {
  it('controlled sort: indicator + onSortChange, rows as given', () => {
    const onSortChange = vi.fn();
    const { rerender } = render(<DataTable {...base} rows={mk(3)} sort={null} onSortChange={onSortChange} />);
    fireEvent.click(screen.getByRole('button', { name: /Tên/ }));
    expect(onSortChange).toHaveBeenCalledWith({ key: 'n', dir: 'asc' });
    expect(screen.getByRole('columnheader').getAttribute('aria-sort')).toBeNull();
    rerender(<DataTable {...base} rows={mk(3)} sort={{ key: 'n', dir: 'desc' }} onSortChange={onSortChange} />);
    expect(screen.getByRole('columnheader').getAttribute('aria-sort')).toBe('descending');
  });
  it('client sort orders rows', () => {
    render(<DataTable {...base} rows={mk(3)} defaultSort={{ key: 'n', dir: 'desc' }} />);
    const cells = screen.getAllByRole('cell').map((c) => c.textContent);
    expect(cells).toEqual(['Tên 03', 'Tên 02', 'Tên 01']);
  });
});

describe('DataTable compact density (#128)', () => {
  it('uses the design scale; default is unchanged', () => {
    const { container, rerender } = render(<DataTable {...base} rows={mk(2)} density="compact" />);
    expect(container.querySelector('table')!.className).toContain('text-[13px]');
    expect(screen.getAllByRole('cell')[0].className).toContain('px-1.5');
    rerender(<DataTable {...base} rows={mk(2)} />);
    expect(container.querySelector('table')!.className).toContain('text-sm');
    expect(screen.getAllByRole('cell')[0].className).toContain('px-3');
  });
  it('Badge size sm', () => {
    render(<Badge size="sm">x</Badge>);
    expect(screen.getByText('x').className).toContain('text-[13px]');
  });
});

describe('DataTable selection, chevron, density', () => {
  it('select-all, row toggle, highlight, indeterminate', () => {
    const onSel = vi.fn();
    render(<DataTable {...base} rows={mk(3)} selectable onSelectionChange={onSel} chevron density="compact" rowActions={() => <button>Sửa</button>} />);
    const all = screen.getByLabelText('Chọn tất cả') as HTMLInputElement;
    fireEvent.click(screen.getByLabelText('Chọn dòng 2'));
    expect(onSel).toHaveBeenLastCalledWith(['2']);
    expect(all.indeterminate).toBe(true);
    expect(screen.getAllByRole('row')[2].getAttribute('aria-selected')).toBe('true');
    expect(screen.getAllByRole('row')[2].className).toContain('bg-brand-50');
    fireEvent.click(all);
    expect(onSel).toHaveBeenLastCalledWith(['2', '1', '3']);
    fireEvent.click(all);
    expect(onSel).toHaveBeenLastCalledWith([]);
    expect(screen.getAllByRole('cell')[0].className).toContain('px-1.5');
  });
  it('controlled selection', () => {
    render(<DataTable {...base} rows={mk(2)} selectable selectedKeys={['1']} />);
    expect((screen.getByLabelText('Chọn dòng 1') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Chọn dòng 2') as HTMLInputElement).checked).toBe(false);
  });
});

describe('FilterBar', () => {
  it('multi-row with reset link', () => {
    const onReset = vi.fn();
    render(<FilterBar rows={[<span key="a">hàng 2</span>, <span key="b">hàng 3</span>]} onReset={onReset}><span>hàng 1</span></FilterBar>);
    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại bộ lọc' }));
    expect(onReset).toHaveBeenCalled();
    expect(screen.getByText('hàng 3').parentElement!.textContent).toContain('Đặt lại bộ lọc');
  });
});
