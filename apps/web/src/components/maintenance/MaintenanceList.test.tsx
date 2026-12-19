// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { TicketDto } from '@dt/shared';
import { MaintenanceList } from './MaintenanceList';

const t = (id: string, o: Partial<TicketDto> = {}) => ({ id, code: `PBT-${id}`, siteId: '4', siteName: `NM ${id}`, title: 't', issue: 'v', priority: 'cao', status: 'moi_tao', assignee: null, dueDate: null, updatedAt: '2025-01-20T02:00:00Z', createdAt: '2025-01-20T02:00:00Z', ...o }) as unknown as TicketDto;
const items = [t('1'), t('2', { siteId: null as never, siteName: null as never })];
vi.mock('@/lib/api/hooks', () => ({ useTicketList: () => ({ data: { items, total: items.length }, isPending: false, isError: false, refetch: vi.fn() }) }));
afterEach(cleanup);

describe('MaintenanceList site link', () => {
  it('links the site to the công trình page; clicking it does not open the drawer, clicking the row does', () => {
    const onOpen = vi.fn();
    render(<MaintenanceList filters={{ from: 'a', to: 'b' }} today="2025-01-20" selectedId={null} onOpen={onOpen} />);
    const a = screen.getByRole('link', { name: 'NM 1' }) as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe('/projects/4');
    fireEvent.click(a);
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('PBT-1'));
    expect(onOpen).toHaveBeenCalledWith('1');
  });
  it('keeps "–" without a link when the ticket has no site', () => {
    render(<MaintenanceList filters={{ from: 'a', to: 'b' }} today="2025-01-20" selectedId={null} onOpen={vi.fn()} />);
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});
