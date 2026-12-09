import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { Card, Input, StatCard, Stepper, StatusBadge, Timeline, formatSigned } from '@/core';

const text = (s: string) => s.replace(/<[^>]+>/g, '');

describe('status chips', () => {
  it.each([
    ['severity', 'cao', 'Cao', 'text-sev-high'],
    ['severity', 'trung_binh', 'Trung bình', 'text-sev-medium'],
    ['severity', 'thap', 'Thấp', 'text-sev-low'],
    ['priority', 'cao', 'Cao', 'text-sev-high'],
    ['ticket', 'hoan_thanh', 'Hoàn thành', 'text-brand-700'],
    ['customerStatus', 'tam_ngung', 'Tạm ngừng', 'text-sev-medium'],
    ['customerType', 'doanh_nghiep', 'Doanh nghiệp', 'text-sev-low'],
    ['customerType', 'ho_san_xuat', 'Hộ sản xuất', 'text-brand-700'],
  ] as const)('%s/%s renders label, tone and an icon', (kind, value, label, cls) => {
    const out = html(<StatusBadge kind={kind} value={value} />);
    expect(text(out)).toBe(label);
    expect(out).toContain(cls);
    expect(out).toContain('<svg');
  });
  it('icon can be hidden; unknown value has no icon', () => {
    expect(html(<StatusBadge kind="severity" value="cao" icon={false} />)).not.toContain('<svg');
    expect(html(<StatusBadge kind="severity" value="??" />)).not.toContain('<svg');
  });
});

describe('Card tones', () => {
  it('green and blue tint and icon colour', () => {
    expect(html(<Card tone="green" title="AI" icon={<i />}>x</Card>)).toContain('bg-brand-50');
    const blue = html(<Card tone="blue" title="Ghi chú" icon={<i />}>x</Card>);
    expect(blue).toContain('bg-blue-50');
    expect(blue).toContain('text-sev-low');
    expect(html(<Card tone="highlight">x</Card>)).toContain('bg-brand-50');
  });
});

describe('formatSigned', () => {
  it('uses explicit plus and Unicode minus with vi-VN digits', () => {
    expect(formatSigned(3)).toBe('+3');
    expect(formatSigned(-2)).toBe('−2');
    expect(formatSigned(-33.3, 1)).toBe('−33,3');
    expect(formatSigned(0)).toBe('0');
  });
});

describe('StatCard delta', () => {
  it('up is green with arrow, abs + percent', () => {
    const out = html(<StatCard label="Tổng" value="24" deltaAbs={3} delta={14.3} icon={<i />} />);
    expect(text(out)).toContain('+3 (+14,3%)');
    expect(out).toContain('text-brand-700');
    expect(out).toContain('data-delta="up"');
  });
  it('delta number stays in one nowrap, non-shrinking element with solid triangles', () => {
    const out = html(<StatCard label="a" value="1" deltaAbs={5} delta={4.1} deltaLabel="so với 7 ngày trước" />);
    expect(out).toMatch(/shrink-0[^"]*whitespace-nowrap[^>]*>.*▲.*\+5 \(\+4,1%\)<\/span>/);
    expect(out).not.toContain('<svg');
  });
  it('down is red', () => {
    const out = html(<StatCard label="Tổng" value="24" deltaAbs={-4} delta={-36.4} />);
    expect(text(out)).toContain('−4 (−36,4%)');
    expect(out).toContain('text-sev-high');
    expect(out).toContain('data-delta="down"');
  });
  it('invertDelta makes a decrease green; value can be red', () => {
    const out = html(<StatCard label="Quá hạn" value="4" valueDanger deltaAbs={-2} delta={-33.3} invertDelta />);
    expect(text(out)).toContain('−2 (−33,3%)');
    expect(out).toContain('data-delta="down"');
    expect(out).toMatch(/text-brand-700[^"]*"[^>]*data-delta="down"/);
    expect(out).toContain('text-sev-high');
  });
  it('inverted increase is red; percent only and abs only', () => {
    expect(html(<StatCard label="a" value="1" delta={5} invertDelta />)).toContain('text-sev-high');
    expect(text(html(<StatCard label="a" value="1" delta={5} />))).toContain('+5,0%');
    expect(text(html(<StatCard label="a" value="1" deltaAbs={5} deltaLabel="so với 7 ngày trước" />))).toContain('+5so với 7 ngày trước');
  });
  it('tone colours the icon tile', () => {
    expect(html(<StatCard label="a" value="1" tone="red" icon={<i />} />)).toContain('bg-sev-high-bg');
  });
});

describe('Stepper', () => {
  const steps = [
    { label: 'Mới tạo', state: 'done' as const, at: '09/12 08:00' },
    { label: 'Đang xử lý', state: 'current' as const },
    { label: 'Hoàn thành', state: 'todo' as const },
  ];
  it('renders states, current step and dash for missing timestamps', () => {
    const out = html(<Stepper steps={steps} />);
    expect(out.match(/data-state="done"/g)).toHaveLength(1);
    expect(out).toContain('aria-current="step"');
    expect(out).toContain('data-state="todo"');
    expect(out).toContain('09/12 08:00');
    expect(out.match(/—/g)).toHaveLength(2);
    expect(out).toContain('role="list"');
    expect(out).toContain('Đã hoàn thành');
    expect(out).toContain('Đang thực hiện');
    expect(out).toContain('Chưa thực hiện');
    expect(out).not.toMatch(/>[123]</);
  });
});

describe('Timeline', () => {
  it('renders date, time, tone dot and body', () => {
    const out = html(<Timeline items={[{ date: '09/12/2026', time: '08:30', tone: 'danger', title: 'Cảnh báo', body: 'Sản lượng giảm' }, { date: '08/12/2026', title: 'Tạo' }]} />);
    expect(out).toContain('09/12/2026');
    expect(out).toContain('08:30');
    expect(out).toContain('bg-sev-high');
    expect(out).toContain('Sản lượng giảm');
    expect(out).toContain('role="list"');
  });
});

describe('Input leadingIcon', () => {
  it('pads for the icon and is 40px high', () => {
    const out = html(<Input id="q" label="Tìm" leadingIcon={<svg />} />);
    expect(out).toContain('pl-9');
    expect(out).toContain('h-10');
  });
});
