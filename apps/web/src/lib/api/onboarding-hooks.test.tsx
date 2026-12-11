// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const api = vi.fn();
vi.mock('./client', () => ({ api: (...a: unknown[]) => api(...a) }));
import { useReportMonitoringViewed } from './onboarding-hooks';

afterEach(() => { cleanup(); api.mockReset(); });
function Probe() { useReportMonitoringViewed(); return null; }
const wrap = (ui: React.ReactNode, qc = new QueryClient()) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>;

describe('useReportMonitoringViewed', () => {
  it('posts monitoring_viewed once per mount, even across re-renders', async () => {
    api.mockResolvedValue(undefined);
    const qc = new QueryClient();
    const { rerender } = render(wrap(<Probe />, qc));
    rerender(wrap(<Probe />, qc));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    expect(api).toHaveBeenCalledWith('/onboarding/events', { method: 'POST', body: JSON.stringify({ event: 'monitoring_viewed' }) });
  });
  it('ignores errors', async () => {
    api.mockRejectedValue(new Error('boom'));
    render(wrap(<Probe />));
    await waitFor(() => expect(api).toHaveBeenCalled());
  });
});
