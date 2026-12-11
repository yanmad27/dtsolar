// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ErrorState, ToastList } from '@/core';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const ID = '3f2b8a52-1c1e-4f6a-9d0b-0a1b2c3d4e5f';
const stubClipboard = () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  return writeText;
};

describe('trace id in error UI', () => {
  it('Toast renders the id and the copy button writes it to the clipboard', async () => {
    const writeText = stubClipboard();
    render(<ToastList items={[{ id: 1, title: 'Lỗi', tone: 'error', traceId: ID }]} onDismiss={() => {}} />);
    expect(screen.getByText(ID)).toBeTruthy();
    expect(document.body.textContent).toContain('Mã theo dõi:');
    fireEvent.click(screen.getByRole('button', { name: 'Sao chép mã theo dõi' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(ID));
    await waitFor(() => expect(screen.getAllByText('Đã sao chép').length).toBeGreaterThan(0));
  });

  it('ErrorState renders the id with copy; both are unchanged without a traceId', async () => {
    const writeText = stubClipboard();
    render(<ErrorState message="Không tải được" traceId={ID} />);
    expect(screen.getByText(ID)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sao chép mã theo dõi' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(ID));
    cleanup();
    render(<><ErrorState message="Không tải được" /><ToastList items={[{ id: 2, title: 'Lỗi', tone: 'error' }]} onDismiss={() => {}} /></>);
    expect(document.body.textContent).not.toContain('Mã theo dõi');
    expect(screen.queryByRole('button', { name: 'Sao chép mã theo dõi' })).toBeNull();
  });
});
