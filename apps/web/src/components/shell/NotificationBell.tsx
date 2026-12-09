'use client';
import { useRouter } from 'next/navigation';
import type { NotificationItem } from '@dt/shared';
import { SEVERITY_LABELS } from '@dt/shared';
import { useOrgEvent, type BellSlot } from '@/core';
import { safeHref } from './searchHref';
import { useNotifications, useMarkNotificationSeen } from '@/lib/api/hooks';
import { useQueryClient } from '@tanstack/react-query';


/** Keeps the bell fresh: realtime `alert.updated` invalidates it; window focus refetches (hook default). */
export function useBellSlot(): BellSlot {
  const router = useRouter();
  const qc = useQueryClient();
  const feed = useNotifications();
  const seen = useMarkNotificationSeen();
  useOrgEvent('alert.updated', () => { void qc.invalidateQueries({ queryKey: ['notifications'] }); });
  const open = (n: NotificationItem, close: () => void) => {
    close();
    if (!n.seen) seen.mutate(n.id);
    const href = safeHref(n.href);
    if (href) router.push(href);
  };
  return {
    count: feed.data?.unseenCount ?? 0,
    label: 'Thông báo',
    panel: (close) => (
      <div className="text-sm">
        <p className="border-b border-line px-4 py-3 font-semibold text-ink">Thông báo</p>
        {feed.isPending && <p role="status" className="px-4 py-3 text-muted">Đang tải…</p>}
        {feed.isError && <p role="alert" className="px-4 py-3 text-red-600">Không thể tải thông báo. <button type="button" className="underline" onClick={() => void feed.refetch()}>Thử lại</button></p>}
        {feed.data && !feed.data.items.length && <p className="px-4 py-3 text-muted">Không có thông báo mới</p>}
        {feed.data && feed.data.items.length > 0 && (
          <ul>
            {feed.data.items.map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => open(n, close)} className="flex w-full items-start gap-2 px-4 py-2.5 text-left hover:bg-slate-100">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.seen ? 'bg-transparent' : 'bg-sev-high'}`} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className={`block truncate text-ink ${n.seen ? '' : 'font-semibold'}`}>{n.title}</span>
                    <span className="block truncate text-xs text-muted">{[n.siteName, SEVERITY_LABELS[n.severity]].filter(Boolean).join(' · ')}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" onClick={() => { close(); router.push('/alerts-analysis'); }} className="w-full border-t border-line px-4 py-2.5 text-center font-medium text-brand-700 hover:bg-slate-100">Xem tất cả</button>
      </div>
    ),
  };
}
