// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { CustomerDto } from '@dt/shared';
import { CustomerDetailPanel } from './CustomerDetailPanel';

afterEach(cleanup);

describe('CustomerDetailPanel', () => {
  it('keeps the heading name separate from the status and exposes the full customer name', () => {
    const name = 'Công ty có tên rất dài '.repeat(30).trim();
    const { getByRole, getByTitle, container } = render(<CustomerDetailPanel customer={{ id: '1', name, type: 'doanh_nghiep', status: 'active', siteCount: 0, capacityMwp: null } as CustomerDto} canWrite={false} onEdit={() => {}} onDelete={() => {}} />);
    expect(getByRole('heading', { level: 2, name: name.trim() })).toBeTruthy();
    expect(getByTitle(name).className).toContain('truncate');
    expect(container.querySelector('.sr-only')?.textContent).toBe('Đang hoạt động');
  });
  it('allows long contact names to wrap and keeps the full email available', () => {
    const contactName = 'Nguyễn'.repeat(60);
    const email = 'contact@' + 'company'.repeat(30) + '.vn';
    const { container } = render(<CustomerDetailPanel customer={{ id: '1', name: 'Công ty', type: 'doanh_nghiep', status: 'active', contactName, email, siteCount: 0, capacityMwp: null } as CustomerDto} canWrite={false} onEdit={() => {}} onDelete={() => {}} />);
    const contact = [...container.querySelectorAll('dd')].find((dd) => dd.textContent === contactName)!;
    expect(contact.className).toContain('break-words');
    expect(contact.innerHTML).not.toContain('whitespace-nowrap');
    expect([...container.querySelectorAll('[title]')].some((el) => el.getAttribute('title') === email)).toBe(true);
    expect(container.querySelectorAll('[data-testid="sidepanel-divider"]')).toHaveLength(2);
  });
});
