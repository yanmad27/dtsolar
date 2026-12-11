// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ErrorState, ToastList, ToastProvider, useToast } from '@/core';
import { act } from '@testing-library/react';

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

  it('an error toast with a traceId lives 15 s; one without keeps 5 s', () => {
    vi.useFakeTimers();
    let api!: ReturnType<typeof useToast>;
    const Grab = () => { api = useToast(); return null; };
    render(<ToastProvider><Grab /></ToastProvider>);
    act(() => { api.toast({ title: 'A', tone: 'error', traceId: ID }); api.toast({ title: 'B', tone: 'error' }); });
    act(() => { vi.advanceTimersByTime(6000); });
    expect(screen.queryByText('B')).toBeNull();
    expect(screen.getByText('A')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(10000); });
    expect(screen.queryByText('A')).toBeNull();
    vi.useRealTimers();
  });
});
