// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { DataTable, Drawer, Modal } from '@/core';

afterEach(() => { cleanup(); document.body.style.overflow = ''; });

function Harness({ children }: { children?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>mở</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Hộp thoại">{children ?? <input aria-label="ô 1" />}</Modal>
    </>
  );
}

describe('Modal / Drawer lifecycle (DOM)', () => {
  it('focuses the first control when mounted already open', () => {
    render(<Modal open onClose={() => {}} title="T"><input aria-label="a" /><input aria-label="b" /></Modal>);
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
  });

  it('restores focus to the opener on close and Escape closes', () => {
    render(<Harness />);
    const opener = screen.getByText('mở');
    opener.focus();
    fireEvent.click(opener);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(document.activeElement).not.toBe(opener);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('Tab / Shift+Tab wrap, skipping a hidden last input', () => {
    render(
      <Modal open onClose={() => {}} title="T" footer={<button>Lưu</button>}>
        <input aria-label="a" />
        <input type="hidden" name="h" />
        <div hidden><button>ẩn</button></div>
      </Modal>,
    );
    const dlg = screen.getByRole('dialog');
    const close = screen.getByLabelText('Đóng');
    const save = screen.getByText('Lưu');
    save.focus();
    fireEvent.keyDown(dlg, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(dlg, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(save);
  });

  it('pulls stray focus back inside on Tab', () => {
    render(<><button>ngoài</button><Modal open onClose={() => {}} title="T"><input aria-label="a" /></Modal></>);
    screen.getByText('ngoài').focus();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Tab' });
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
  });

  it('overlapping overlays keep the original body overflow until the last one closes (both orders)', () => {
    for (const order of ['modal-first', 'drawer-first'] as const) {
      document.body.style.overflow = 'auto';
      const a = render(<Modal open onClose={() => {}} title="A">x</Modal>);
      const b = render(<Drawer open onClose={() => {}} title="B">y</Drawer>);
      expect(document.body.style.overflow).toBe('hidden');
      (order === 'modal-first' ? a : b).unmount();
      expect(document.body.style.overflow).toBe('hidden');
      (order === 'modal-first' ? b : a).unmount();
      expect(document.body.style.overflow).toBe('auto');
    }
  });
});

describe('DataTable controlled pagination (DOM)', () => {
  const cols = [{ key: 'n', header: 'N' }];
  const rows = [{ id: '1', n: 'x' }];
  it('calls onPageChange once with the last valid page when total shrinks, showing loading meanwhile', () => {
    const onPageChange = vi.fn();
    const props = { caption: 'c', columns: cols, rows, rowKey: (r: { id: string }) => r.id, pageSize: 10, page: 5, onPageChange };
    const { container, rerender } = render(<DataTable {...props} total={50} />);
    expect(onPageChange).not.toHaveBeenCalled();
    rerender(<DataTable {...props} total={25} />); // 3 pages, parent still on 5
    expect(onPageChange).toHaveBeenCalledTimes(1);
    expect(onPageChange).toHaveBeenCalledWith(3);
    expect(container.querySelector('[data-skeleton-row]')).not.toBeNull();
    rerender(<DataTable {...props} total={25} />);
    expect(onPageChange).toHaveBeenCalledTimes(1); // no loop
    rerender(<DataTable {...props} page={3} total={25} />);
    expect(container.querySelector('[data-skeleton-row]')).toBeNull();
  });
});
