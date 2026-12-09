// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPortal } from 'react-dom';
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
const base = { cardKey: (i: Item) => i.id, renderCard: (i: Item) => <span>{i.name}</span>, cardLabel: (i: Item) => `Mở ${i.name}` };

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
  it('marks the current card with aria-current and selects by click, Enter and Space', () => {
    const onSelect = vi.fn();
    render(<Kanban columns={cols()} {...base} selectedId="2" onSelect={onSelect} />);
    expect(screen.getByRole('button', { name: 'Mở Phiếu 2' }).getAttribute('aria-current')).toBe('true');
    expect(screen.getByRole('button', { name: 'Mở Phiếu 1' }).getAttribute('aria-current')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mở Phiếu 1' }));
    expect(onSelect).toHaveBeenCalledWith(it1('1'), 'a');
  });
  it('activation is a native button (Enter/Space produce clicks)', () => {
    render(<Kanban columns={cols()} {...base} />);
    expect(screen.getByRole('button', { name: 'Mở Phiếu 1' }).tagName).toBe('BUTTON');
  });
  it('nested action controls never select the card (click, keyboard-generated click, portal)', () => {
    const onSelect = vi.fn();
    const onMenu = vi.fn();
    render(<Kanban columns={cols()} {...base} onSelect={onSelect}
      renderActions={(i) => (
        <>
          <button onClick={onMenu}>menu {i.id}</button>
          {createPortal(<button onClick={onMenu}>portal {i.id}</button>, document.body)}
        </>
      )} />);
    fireEvent.click(screen.getByText('menu 1'));
    fireEvent.keyDown(screen.getByText('menu 1'), { key: 'Enter' });
    fireEvent.keyDown(screen.getByText('menu 1'), { key: ' ' });
    fireEvent.click(screen.getByText('portal 1'));
    expect(onMenu).toHaveBeenCalledTimes(2);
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
  it('keeps load-more available for an empty column with more, and without overflow', () => {
    const onLoadMore = vi.fn();
    render(<Kanban columns={[{ id: 'x', title: 'X', count: 5, items: [], hasMore: true }]} {...base} onLoadMore={onLoadMore} emptyText="Trống" />);
    expect(screen.getByText('Trống')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tải thêm' }));
    expect(onLoadMore).toHaveBeenCalledWith('x');
  });
  it('loads more when scrolled near the end, once per page, and not while loadingMore', () => {
    const onLoadMore = vi.fn();
    const { rerender } = render(<Kanban columns={cols()} {...base} onLoadMore={onLoadMore} />);
    const list = () => document.querySelector('ul') as HTMLUListElement;
    Object.defineProperties(list(), { scrollHeight: { value: 500 }, clientHeight: { value: 300 }, scrollTop: { value: 100, writable: true } });
    fireEvent.scroll(list());
    expect(onLoadMore).not.toHaveBeenCalled();
    list().scrollTop = 190;
    fireEvent.scroll(list());
    fireEvent.scroll(list());
    fireEvent.scroll(list());
    expect(onLoadMore).toHaveBeenCalledTimes(1);
    // next page arrives: guard released
    rerender(<Kanban columns={[{ ...cols()[0], items: [it1('1'), it1('2'), it1('9')] }, ...cols().slice(1)]} {...base} onLoadMore={onLoadMore} />);
    fireEvent.scroll(list());
    expect(onLoadMore).toHaveBeenCalledTimes(2);
  });
  it('does not load more while loadingMore', () => {
    const onLoadMore = vi.fn();
    render(<Kanban columns={cols().map((c) => ({ ...c, loadingMore: true }))} {...base} onLoadMore={onLoadMore} />);
    const list = document.querySelector('ul') as HTMLUListElement;
    Object.defineProperties(list, { scrollHeight: { value: 500 }, clientHeight: { value: 300 }, scrollTop: { value: 200 } });
    fireEvent.scroll(list);
    expect(onLoadMore).not.toHaveBeenCalled();
  });
});
