// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { DataTable } from '@/core';

afterEach(cleanup);

const base = {
  caption: 'c',
  columns: [{ key: 'n', header: 'N' }],
  rows: [{ id: '1', n: 'x' }],
  rowKey: (r: { id: string }) => r.id,
  pageSize: 10,
  page: 1,
  total: 126,
  onPageChange: () => {},
};

describe('DataTable range label', () => {
  it('keeps the default text', () => {
    const { container } = render(<DataTable {...base} noun="khách hàng" />);
    expect(container.querySelector('nav span')?.textContent).toBe('Hiển thị 1 – 10 trên 126 khách hàng');
  });
  it('formatRange overrides it', () => {
    const { container } = render(
      <DataTable {...base} formatRange={(a, b, n) => `Hiển thị ${a}–${b} trong ${n} khách hàng`} />,
    );
    expect(container.querySelector('nav span')?.textContent).toBe('Hiển thị 1–10 trong 126 khách hàng');
  });
});
