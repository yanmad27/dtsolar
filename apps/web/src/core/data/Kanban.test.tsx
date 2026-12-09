// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Kanban, type KanbanColumn } from '@/core';

afterEach(cleanup);

interface Item { id: string; name: string }
const it1 = (id: string): Item => ({ id, name: `Phiếu ${id}` });
const cols = (over: Partial<KanbanColumn<Item>> = {}): Array<KanbanColumn<Item>> => [
  { id: 'a', title: 'Mới tạo', tone: 'neutral', count: 6, items: [it1('1'), it1('2')], hasMore: true },
  { id: 'b', title: 'Đang xử lý', tone: 'info', count: 12, items: [it1('3')], ...over },
  { id: 'c', title: 'Hoàn thành', tone: 'success', count: 1000, items: [] },
];
const base = { cardKey: (i: Item) => i.id, renderCard: (i: Item) => <span>{i.name}</span>, cardLabel: (i: Item) => i.name };

describe('Kanban', () => {
  it('renders columns with server counts (not loaded length) and cards', () => {
    render(<Kanban columns={cols()} {...base} />);
    expect(screen.getByRole('region', { name: /Mới tạo/ })).toBeTruthy();
    expect(screen.getByLabelText('6 mục')).toBeTruthy();
    expect(screen.getByLabelText('1.000 mục')).toBeTruthy();
    expect(screen.getByText('Phiếu 3')).toBeTruthy();
  });
  it('shows empty and loading columns', () => {
    render(<Kanban columns={cols({ loading: true })} {...base} emptyText="Trống" />);
    expect(screen.getByText('Trống')).toBeTruthy();
    expect(document.querySelector('[aria-busy], .animate-pulse')).toBeTruthy();
  });
  it('marks the selected card and selects by click and keyboard', () => {
    const onSelect = vi.fn();
    render(<Kanban columns={cols()} {...base} selectedId="2" onSelect={onSelect} />);
    expect(screen.getByRole('button', { name: 'Phiếu 2' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Phiếu 1' }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Phiếu 1' }));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Phiếu 3' }), { key: 'Enter' });
    expect(onSelect).toHaveBeenNthCalledWith(1, it1('1'), 'a');
    expect(onSelect).toHaveBeenNthCalledWith(2, it1('3'), 'b');
  });
  it('ignores keys from nested controls', () => {
    const onSelect = vi.fn();
    render(<Kanban columns={cols()} {...base} onSelect={onSelect} renderCard={(i) => <button>menu {i.id}</button>} />);
    fireEvent.keyDown(screen.getByText('menu 1'), { key: 'Enter' });
    expect(onSelect).not.toHaveBeenCalled();
  });
  it('calls onLoadMore per column via the button, only when hasMore', () => {
    const onLoadMore = vi.fn();
    render(<Kanban columns={cols()} {...base} onLoadMore={onLoadMore} />);
    const btns = screen.getAllByRole('button', { name: 'Tải thêm' });
    expect(btns).toHaveLength(1);
    fireEvent.click(btns[0]);
    expect(onLoadMore).toHaveBeenCalledWith('a');
  });
  it('loads more when scrolled near the end, not while loadingMore', () => {
    const onLoadMore = vi.fn();
    const { rerender } = render(<Kanban columns={cols()} {...base} onLoadMore={onLoadMore} />);
    const list = document.querySelector('ul') as HTMLUListElement;
    Object.defineProperties(list, { scrollHeight: { value: 500 }, clientHeight: { value: 300 }, scrollTop: { value: 100, writable: true } });
    fireEvent.scroll(list);
    expect(onLoadMore).not.toHaveBeenCalled();
    list.scrollTop = 190;
    fireEvent.scroll(list);
    expect(onLoadMore).toHaveBeenCalledWith('a');
    onLoadMore.mockClear();
    rerender(<Kanban columns={cols().map((c) => ({ ...c, loadingMore: true }))} {...base} onLoadMore={onLoadMore} />);
    fireEvent.scroll(document.querySelector('ul') as HTMLUListElement);
    expect(onLoadMore).not.toHaveBeenCalled();
  });
});
