// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import type { CustomerDto } from '@dt/shared';
import { CustomerDetailPanel } from './CustomerDetailPanel';

describe('CustomerDetailPanel', () => {
  it('allows long contact names to wrap and keeps the full email available', () => {
    const contactName = 'Nguyễn'.repeat(60);
    const email = 'contact@' + 'company'.repeat(30) + '.vn';
    const { container } = render(<CustomerDetailPanel customer={{ id: '1', name: 'Công ty', type: 'doanh_nghiep', status: 'active', contactName, email, siteCount: 0, capacityMwp: null } as CustomerDto} canWrite={false} onEdit={() => {}} onDelete={() => {}} />);
    const contact = [...container.querySelectorAll('dd')].find((dd) => dd.textContent === contactName)!;
    expect(contact.className).toContain('break-words');
    expect(contact.innerHTML).not.toContain('whitespace-nowrap');
    expect(container.querySelector('[title]')?.getAttribute('title')).toBe(email);
    expect(container.querySelectorAll('[data-testid="sidepanel-divider"]')).toHaveLength(2);
  });
});
