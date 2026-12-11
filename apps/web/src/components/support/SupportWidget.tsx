'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { LifeBuoy, X } from 'lucide-react';
import { ChatPanel, type ChatMessage } from './ChatPanel';
import { ReportForm } from './ReportForm';
import { OPEN_EVENT } from '../onboarding/OnboardingHost';

const HIDDEN_ROUTES = ['/', '/login', '/signup'];

/**
 * Floating support launcher + non-modal panel (chat / bug report). Sits bottom-RIGHT; the onboarding checklist is bottom-LEFT.
 * Chat history lives here (state only) so it survives tab switches but not a reload.
 */
export function SupportWidget() {
  const pathname = usePathname() ?? '/';
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'chat' | 'report'>('chat');
  const panelRef = useRef<HTMLDivElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  useEffect(() => { if (open) panelRef.current?.focus(); }, [open]);
  const close = () => { setOpen(false); launcherRef.current?.focus(); };

  if (HIDDEN_ROUTES.includes(pathname)) return null;
  return (
    <div className="fixed bottom-4 right-4 z-40 flex flex-col items-end gap-2" data-testid="support-widget">
      <div
          ref={panelRef} hidden={!open} role="dialog" aria-modal="false" aria-label="Hỗ trợ" tabIndex={-1}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}
          className={`${open ? 'flex' : 'hidden'} h-[520px] max-h-[80vh] w-[380px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-[14px] border border-[#eaedf1] bg-white shadow-lg max-sm:w-[calc(100vw-2rem)]`}
        >
          <div className="flex items-center justify-between bg-[#112238] px-4 py-3 text-white">
            <span className="font-semibold">Hỗ trợ</span>
            <button type="button" aria-label="Đóng hỗ trợ" onClick={close}><X size={18} /></button>
          </div>
          <div role="tablist" className="flex border-b border-[#eaedf1]">
            {([['chat', 'Trợ lý'], ['report', 'Báo lỗi']] as const).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                className={`flex-1 py-2 text-sm ${tab === k ? 'border-b-2 border-[#16a34a] font-semibold text-[#0a8723]' : 'text-slate-600'}`}>{label}</button>
            ))}
          </div>
          <button type="button" onClick={() => { window.dispatchEvent(new Event(OPEN_EVENT)); close(); }}
            className="border-b border-[#eaedf1] px-4 py-2 text-left text-sm font-medium text-[#0a8723] hover:bg-[#f4f8f5]">Hướng dẫn bắt đầu</button>
          <div className="min-h-0 flex-1">
            <div className="h-full" hidden={tab !== 'chat'}><ChatPanel pathname={pathname} messages={messages} setMessages={setMessages} onReport={() => setTab('report')} /></div>
            <div className="h-full" hidden={tab !== 'report'}><ReportForm route={pathname} /></div>
          </div>
      </div>
      <button
        ref={launcherRef} type="button" data-tour="support-widget" aria-expanded={open} aria-haspopup="dialog"
        onClick={() => (open ? close() : setOpen(true))}
        className="flex items-center gap-2 rounded-full bg-[#16a34a] px-4 py-3 text-sm font-semibold text-white shadow-lg hover:bg-[#0a8723]"
      >
        <LifeBuoy size={18} aria-hidden="true" /> Hỗ trợ
      </button>
    </div>
  );
}
