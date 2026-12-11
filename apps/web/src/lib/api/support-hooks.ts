import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { CreateSupportReportRequest, SupportChatRequest, SupportChatResponse, SupportReportDto } from '@dt/shared';
import { api } from './client';

export const useSupportChat = () =>
  useMutation({ mutationFn: (body: SupportChatRequest) => api<SupportChatResponse>('/support/chat', { method: 'POST', body: JSON.stringify(body) }) });

export const useCreateSupportReport = () =>
  useMutation({ mutationFn: (body: CreateSupportReportRequest) => api<SupportReportDto>('/support/reports', { method: 'POST', body: JSON.stringify(body) }) });

export const isTerminalReport = (r: SupportReportDto) => r.status === 'created' || r.status === 'failed';
export const POLL_FIRST_MS = 3000;
export const POLL_MAX_DELAY_MS = 15000;
export const POLL_TOTAL_MS = 120000;
/** Bounded backoff: 3s, 4.5s, 6.75s … capped at 15s. */
export const pollDelay = (attempt: number) => Math.min(POLL_FIRST_MS * 1.5 ** attempt, POLL_MAX_DELAY_MS);

/** Follows a report until created/failed, a non-429 4xx, or POLL_TOTAL_MS elapsed (then `timedOut`; `recheck` restarts). Stops on unmount. */
export function useSupportReportStatus(initial: SupportReportDto | null) {
  const [report, setReport] = useState<SupportReportDto | null>(initial);
  const [timedOut, setTimedOut] = useState(false);
  const [run, setRun] = useState(0);
  useEffect(() => { setReport(initial); setTimedOut(false); }, [initial]);
  const id = report?.id;
  const done = report ? isTerminalReport(report) : true;
  useEffect(() => {
    if (!id || done) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = Date.now();
    setTimedOut(false);
    const schedule = (attempt: number) => {
      timer = setTimeout(async () => {
        try {
          const next = await api<SupportReportDto>(`/support/reports/${id}/status`);
          if (stopped) return;
          setReport(next);
          if (isTerminalReport(next)) return;
        } catch (e) {
          const st = (e as { status?: number })?.status;
          if (stopped) return;
          if (st && st >= 400 && st < 500 && st !== 429) { setTimedOut(true); return; } // won't fix itself: let the user recheck manually
        }
        if (stopped) return;
        if (Date.now() - start >= POLL_TOTAL_MS) { setTimedOut(true); return; }
        schedule(attempt + 1);
      }, pollDelay(attempt));
    };
    schedule(0);
    return () => { stopped = true; if (timer) clearTimeout(timer); };
  }, [id, done, run]);
  return { report, timedOut, recheck: () => setRun((n) => n + 1) };
}
