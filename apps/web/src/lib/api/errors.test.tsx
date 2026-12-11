// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ErrorState, ToastProvider, useToast } from '@/core';
import { HttpError } from './client';
import { errorStateProps, toastError, traceIdOf, withTraceId } from './errors';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const ID = '3f2b8a52-1c1e-4f6a-9d0b-0a1b2c3d4e5f';
const err = new HttpError(500, 'Lỗi máy chủ', undefined, ID);

function stubClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  return writeText;
}

describe('trace id helpers', () => {
  it('traceIdOf / withTraceId', () => {
    expect(traceIdOf(err)).toBe(ID);
    expect(traceIdOf(new Error('x'))).toBeUndefined();
    expect(withTraceId('Lỗi.', err)).toBe(`Lỗi. Mã theo dõi: ${ID}`);
    expect(withTraceId('Lỗi.', new Error('x'))).toBe('Lỗi.');
  });

  it('toastError keeps a non-HttpError message and falls back otherwise', () => {
    const toast = vi.fn();
    toastError(toast, new TypeError('Failed to fetch'), 'Tiêu đề');
    expect(toast).toHaveBeenLastCalledWith({ title: 'Tiêu đề', description: 'Failed to fetch', tone: 'error', traceId: undefined });
    toastError(toast, 'weird', 'Tiêu đề', 'Vui lòng thử lại.');
    expect(toast).toHaveBeenLastCalledWith({ title: 'Tiêu đề', description: 'Vui lòng thử lại.', tone: 'error', traceId: undefined });
    toastError(toast, err, 'Tiêu đề');
    expect(toast).toHaveBeenLastCalledWith({ title: 'Tiêu đề', description: 'Lỗi máy chủ', tone: 'error', traceId: ID });
  });

  it('failing mutation toast renders and copies the id', async () => {
    const writeText = stubClipboard();
    function Btn() { const { toast } = useToast(); return <button onClick={() => toastError(toast, err, 'Không lưu được')}>go</button>; }
    render(<ToastProvider><Btn /></ToastProvider>);
    fireEvent.click(screen.getByText('go'));
    expect(await screen.findByText(ID)).toBeTruthy();
    expect(document.body.textContent).toContain('Mã theo dõi:');
    fireEvent.click(screen.getByRole('button', { name: 'Sao chép mã theo dõi' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(ID));
    act(() => {});
  });

  it('failing list ErrorState renders and copies the id', async () => {
    const writeText = stubClipboard();
    render(<ErrorState message="Không tải được danh sách." {...errorStateProps(err)} />);
    expect(screen.getByText(ID)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sao chép mã theo dõi' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(ID));
    cleanup();
    render(<ErrorState message="x" {...errorStateProps(new Error('plain'))} />);
    expect(document.body.textContent).not.toContain('Mã theo dõi');
  });
});
