import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup as html } from 'react-dom/server';
import type { PermissionCode } from '@dt/shared';
import {
  BarChart, Can, DataTable, DetailRow, DonutChart, EmptyState, ErrorState, FilterBar, FormField, LineChart, LoadingSkeleton, SidePanel, StatCard, ToastList,
  chartFormat, dialogKey, formatDate, formatKWh, formatMWp, formatNumber, formatPercent, hasPermission, nextSort, paginate, sortRows,
} from '@/core';

const READ = 'customers:read' as PermissionCode;
const WRITE = 'customers:write' as PermissionCode;
let perms: string[] | undefined = [READ];
vi.mock('@/lib/api/auth', () => ({ useAuth: () => ({ user: perms ? { permissions: perms } : null }) }));

describe('format helpers', () => {
  it('number uses vi-VN grouping and decimals', () => {
    expect(formatNumber(1000, 2)).toBe('1.000,00');
    expect(formatNumber(1234567.891, 1)).toBe('1.234.567,9');
    expect(formatNumber(null)).toBe('–');
    expect(formatNumber(Number.NaN)).toBe('–');
  });
  it('MWp / kWh / percent', () => {
    expect(formatMWp(86.24)).toBe('86,24 MWp');
    expect(formatKWh(1250.5)).toBe('1.250,5 kWh');
    expect(formatPercent(87.5)).toBe('87,5%');
  });
  it('date is dd/MM/yyyy without timezone shift', () => {
    expect(formatDate('2026-03-09')).toBe('09/03/2026');
    expect(formatDate('2026-03-09T23:30:00Z')).toBe('09/03/2026');
    expect(formatDate(new Date(2026, 0, 5))).toBe('05/01/2026');
    expect(formatDate(undefined)).toBe('–');
    expect(formatDate('abc')).toBe('–');
  });
});

describe('Can / permissions', () => {
  it('shows children only when permitted, else fallback', () => {
    perms = [READ];
    expect(html(<Can permission={READ}>ẩn-hiện</Can>)).toContain('ẩn-hiện');
    expect(html(<Can permission={WRITE} fallback="không có quyền">x-secret</Can>)).toBe('không có quyền');
    perms = undefined;
    expect(html(<Can permission={READ}>x-secret</Can>)).toBe('');
  });
  it('hasPermission supports all/any', () => {
    const held = ['a', 'b'];
    expect(hasPermission(held, ['a', 'c'] as never)).toBe(false);
    expect(hasPermission(held, ['a', 'c'] as never, 'any')).toBe(true);
  });
});

interface Row { id: string; name: string; mw: number }
const rows: Row[] = [
  { id: '1', name: 'Bình', mw: 3 }, { id: '2', name: 'An', mw: 10 }, { id: '3', name: 'Cường', mw: 1 },
  { id: '4', name: 'Dũng', mw: 7 }, { id: '5', name: 'Hà', mw: 5 },
];
const cols = [
  { key: 'name', header: 'Tên', sortable: true },
  { key: 'mw', header: 'Công suất', sortable: true, align: 'right' as const },
];
const names = (out: string) => [...out.matchAll(/<td[^>]*>(Bình|An|Cường|Dũng|Hà)<\/td>/g)].map((m) => m[1]);

describe('DataTable', () => {
  it('sorts by default sort and flags aria-sort', () => {
    const out = html(<DataTable caption="Ds" columns={cols} rows={rows} rowKey={(r) => r.id} defaultSort={{ key: 'mw', dir: 'desc' }} />);
    expect(names(out)).toEqual(['An', 'Dũng', 'Hà', 'Bình', 'Cường']);
    expect(out).toContain('aria-sort="descending"');
  });
  it('sort helpers: Vietnamese collation, stable, direction cycle', () => {
    expect(sortRows(rows, { key: 'name', dir: 'asc' }, (r, k) => (r as never)[k]).map((r) => r.name)).toEqual(['An', 'Bình', 'Cường', 'Dũng', 'Hà']);
    expect(nextSort(null, 'a')).toEqual({ key: 'a', dir: 'asc' });
    expect(nextSort({ key: 'a', dir: 'asc' }, 'a')).toEqual({ key: 'a', dir: 'desc' });
    expect(nextSort({ key: 'a', dir: 'desc' }, 'a')).toBeNull();
  });
  it('paginates and shows pager', () => {
    const out = html(<DataTable caption="Ds" columns={cols} rows={rows} rowKey={(r) => r.id} pageSize={2} defaultPage={2} />);
    expect(names(out)).toEqual(['Cường', 'Dũng']);
    expect(out).toContain('Hiển thị 3 – 4 trên 5 dòng');
    expect(paginate(rows, 99, 2).map((r) => r.id)).toEqual(['5']);
  });
  it('renders row actions, filters, loading, empty and error states', () => {
    const base = { caption: 'Ds', columns: cols, rowKey: (r: Row) => r.id };
    expect(html(<DataTable {...base} rows={rows} rowActions={() => <button>Sửa</button>} filters={<FilterBar onReset={() => {}}>f</FilterBar>} />)).toContain('Thao tác');
    expect(html(<DataTable {...base} rows={[]} loading />)).toContain('data-skeleton-row');
    expect(html(<DataTable {...base} rows={[]} emptyTitle="Không có khách hàng" />)).toContain('Không có khách hàng');
    const err = html(<DataTable {...base} rows={rows} error="Lỗi mạng" onRetry={() => {}} />);
    expect(err).toContain('Thử lại');
    expect(err).not.toContain('Bình');
  });
});

describe('dialogKey (Modal / Drawer keyboard policy)', () => {
  const ev = (key: string, shiftKey = false) => ({ key, shiftKey, preventDefault: vi.fn() });
  it('Escape closes', () => {
    const onClose = vi.fn(); const e = ev('Escape');
    dialogKey(e, ['a', 'b'], 'a', onClose);
    expect(onClose).toHaveBeenCalledOnce();
    expect(e.preventDefault).toHaveBeenCalled();
  });
  it('Tab wraps within the dialog', () => {
    expect(dialogKey(ev('Tab'), ['a', 'b'], 'b', vi.fn())).toBe('a');
    expect(dialogKey(ev('Tab', true), ['a', 'b'], 'a', vi.fn())).toBe('b');
    expect(dialogKey(ev('Tab'), ['a', 'b'], 'a', vi.fn())).toBeUndefined();
  });
});

describe('feedback + layout composites', () => {
  it('EmptyState / ErrorState / LoadingSkeleton in Vietnamese', () => {
    expect(html(<EmptyState />)).toContain('Chưa có dữ liệu');
    const e = html(<ErrorState onRetry={() => {}} />);
    expect(e).toContain('role="alert"');
    expect(e).toContain('Thử lại');
    expect(html(<LoadingSkeleton lines={4} />).match(/data-skeleton-line/g)).toHaveLength(4);
  });
  it('ToastList renders live region, tones and dismiss', () => {
    const out = html(<ToastList onDismiss={() => {}} items={[{ id: 1, title: 'Đã lưu', tone: 'success' }, { id: 2, title: 'Lỗi', description: 'x', tone: 'error' }]} />);
    expect(out).toContain('aria-live="polite"');
    expect(out).toContain('role="alert"');
    expect(out).toContain('Đóng thông báo');
  });
  it('StatCard shows value, delta and simulated badge', () => {
    const out = html(<StatCard label="Công suất" value={formatMWp(86.24)} delta={-3.5} deltaLabel="so với tháng trước" simulated />);
    expect(out).toContain('86,24 MWp');
    expect(out).toContain('−3,5%');
    expect(out).toContain('mô phỏng');
    expect(html(<StatCard label="x" value="1" loading />)).toContain('aria-busy="true"');
  });
  it('SidePanel and DetailRow', () => {
    const out = html(<SidePanel title="Khách A" onClose={() => {}}><DetailRow label="SĐT">090</DetailRow></SidePanel>);
    expect(out).toContain('Đóng chi tiết');
    expect(out).toContain('SĐT');
  });
  it('FormField wires id, aria-invalid and message', () => {
    const out = html(<FormField label="Tên" required error="Bắt buộc" id="f1">{(p) => <input {...p} />}</FormField>);
    expect(out).toContain('for="f1"');
    expect(out).toContain('aria-invalid="true"');
    expect(out).toContain('aria-describedby="f1-msg"');
    expect(out).toContain('Bắt buộc');
  });
});

describe('charts', () => {
  const data = [{ d: '2026-03-01', kwh: 1200.5 }, { d: '2026-03-02', kwh: 900 }];
  it('chart formatters are vi-VN / dd/MM/yyyy', () => {
    expect(chartFormat.value(1200.5)).toBe('1.200,50');
    expect(chartFormat.value(1000)).toBe('1.000');
    expect(chartFormat.x('2026-03-01', 'date')).toBe('01/03/2026');
    expect(chartFormat.x('T3', 'category')).toBe('T3');
  });
  it('wrappers render title, unit and the simulated badge', () => {
    const s = [{ key: 'kwh', label: 'Sản lượng' }];
    const line = html(<LineChart data={data} xKey="d" xType="date" series={s} title="Sản lượng ngày" unit="kWh" simulated />);
    expect(line).toContain('Sản lượng ngày');
    expect(line).toContain('mô phỏng');
    expect(html(<BarChart data={data} xKey="d" series={s} title="Cột" />)).not.toContain('mô phỏng');
    expect(html(<DonutChart data={[{ name: 'Cao', value: 2 }]} title="Cảnh báo" simulated />)).toContain('aria-label="Cảnh báo"');
  });
});
