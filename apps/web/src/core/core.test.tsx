import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { Button, Checkbox, DatePicker, Input, Select, StatusBadge, Tabs, Textarea, formatDateVi, maskDateVi, parseDateVi, resolveDateText, resolveStatus } from '@/core';

describe('Button', () => {
  it('renders variant, type=button default and disabled', () => {
    const out = html(<Button variant="danger" disabled>Xóa</Button>);
    expect(out).toContain('bg-sev-high');
    expect(out).toContain('type="button"');
    expect(out).toContain('disabled');
  });
  it('loading disables and shows Vietnamese text', () => {
    const out = html(<Button loading>Lưu</Button>);
    expect(out).toContain('disabled');
    expect(out).toContain('Đang xử lý...');
  });
});

describe('form controls', () => {
  it('Input links label, required and error', () => {
    const out = html(<Input id="n" label="Tên" required error="Bắt buộc" />);
    expect(out).toContain('for="n"');
    expect(out).toContain('aria-invalid="true"');
    expect(out).toContain('aria-describedby="n-msg"');
    expect(out).toContain('role="alert"');
  });
  it('Textarea and Select render labels and options', () => {
    expect(html(<Textarea id="t" label="Ghi chú" />)).toContain('for="t"');
    const s = html(<Select id="s" label="Hãng" options={[{ value: 'huawei', label: 'Huawei' }]} />);
    expect(s).toContain('Chọn...');
    expect(s).toContain('value="huawei"');
  });
  it('Checkbox label bound', () => {
    expect(html(<Checkbox id="c" label="Đồng ý" disabled />)).toContain('for="c"');
  });
  it('DatePicker shows dd/MM/yyyy', () => {
    expect(html(<DatePicker id="d" label="Ngày" value="2026-03-09" onChange={() => {}} />)).toContain('09/03/2026');
  });
});

describe('DatePicker disabled', () => {
  it('propagates disabled/readOnly to helper controls', () => {
    const d = html(<DatePicker id="d" label="Ngày" value="" onChange={() => {}} disabled />);
    expect(d).toMatch(/aria-label="Mở lịch"[^>]*disabled|disabled[^>]*aria-label="Mở lịch"/);
    expect(d).toMatch(/type="date"[^>]*disabled|disabled[^>]*type="date"/);
    expect(html(<DatePicker id="d" label="Ngày" value="" onChange={() => {}} readOnly />)).toMatch(/disabled[^>]*aria-label="Mở lịch"|aria-label="Mở lịch"[^>]*disabled/);
  });
});

describe('date helpers', () => {
  it('formats and parses', () => {
    expect(formatDateVi('2026-12-31')).toBe('31/12/2026');
    expect(parseDateVi('31/12/2026')).toBe('2026-12-31');
    expect(parseDateVi('31/02/2026')).toBeNull();
    expect(parseDateVi('2026-12-31')).toBeNull();
    expect(parseDateVi(formatDateVi('2026-02-28')!)).toBe('2026-02-28');
  });
  it('masks, validates and emits ISO', () => {
    expect(maskDateVi('31122026')).toBe('31/12/2026');
    expect(maskDateVi('3112')).toBe('31/12');
    expect(resolveDateText('09/03/2026')).toEqual({ iso: '2026-03-09' });
    expect(resolveDateText('31/02/2026').iso).toBe('');
    expect(resolveDateText('31/02/2026').error).toContain('không hợp lệ');
    expect(resolveDateText('')).toEqual({ iso: '' });
    expect(resolveDateText('31/12/202')).toEqual({ iso: '', error: expect.stringContaining('không hợp lệ') });
  });
});

describe('StatusBadge', () => {
  it('maps ticket statuses', () => {
    expect(resolveStatus('ticket', 'cho_khach_xac_nhan').label).toBe('Chờ khách xác nhận');
    expect(html(<StatusBadge kind="ticket" value="hoan_thanh" />)).toContain('Hoàn thành');
  });
  it('maps severity colors', () => {
    expect(html(<StatusBadge kind="severity" value="cao" />)).toContain('text-sev-high');
    expect(html(<StatusBadge kind="severity" value="trung_binh" />)).toContain('Trung bình');
    expect(html(<StatusBadge kind="severity" value="thap" />)).toContain('text-sev-low');
  });
  it('maps site status and falls back for unknown', () => {
    expect(resolveStatus('site', 'dang_hoat_dong').tone).toBe('success');
    expect(resolveStatus('site', 'zzz')).toEqual({ label: 'zzz', tone: 'neutral' });
  });
});

describe('Tabs', () => {
  it('marks selected tab and roving tabindex', () => {
    const out = html(<Tabs items={[{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }]} value="b" onChange={() => {}} />);
    expect(out).toContain('role="tablist"');
    expect(out).toMatch(/id="tab-b"[^>]*aria-selected="true"[^>]*tabindex="0"/);
    expect(out).toMatch(/id="tab-a"[^>]*aria-selected="false"[^>]*tabindex="-1"/);
  });
});
