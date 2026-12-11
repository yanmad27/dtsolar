'use client';
import { useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { SUPPORT_CHAT_MAX_CHARS, SUPPORT_CHAT_MAX_MESSAGES } from '@dt/shared';
import { useSupportChat } from '@/lib/api/support-hooks';

export interface ChatMessage { role: 'user' | 'assistant'; content: string; mode?: 'ai' | 'canned' }

/** Last 10 messages, starting with a user turn. */
export function historyToSend(all: ChatMessage[]) {
  const tail = all.slice(-SUPPORT_CHAT_MAX_MESSAGES);
  const first = tail.findIndex((m) => m.role === 'user');
  return tail.slice(Math.max(first, 0)).map(({ role, content }) => ({ role, content }));
}

export const chatErrorText = (e: unknown) =>
  (e as { status?: number })?.status === 429
    ? 'Bạn đã gửi quá nhiều câu hỏi. Vui lòng thử lại sau ít phút.'
    : 'Không gửi được câu hỏi. Vui lòng thử lại.';

export function ChatPanel({ pathname, messages, setMessages, onReport }: {
  pathname: string; messages: ChatMessage[]; setMessages: Dispatch<SetStateAction<ChatMessage[]>>; onReport: () => void;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [suggest, setSuggest] = useState(false);
  const chat = useSupportChat();
  const busy = useRef(false);

  const send = async () => {
    const content = text.trim();
    if (!content || busy.current) return;
    busy.current = true;
    const next: ChatMessage[] = [...messages, { role: 'user', content }];
    setMessages(next); setText(''); setError(null); setSuggest(false);
    try {
      const res = await chat.mutateAsync({
        messages: historyToSend(next),
        route: pathname,
      });
      setMessages((m) => [...m, { role: 'assistant', content: res.reply, mode: res.mode }]);
      setSuggest(res.suggestReport);
    } catch (e) {
      setMessages(messages); setText((cur) => cur || content); // roll back the unanswered message so history stays alternating
      setError(chatErrorText(e));
    } finally { busy.current = false; }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 space-y-3 overflow-y-auto p-3" aria-live="polite">
        {messages.length === 0 && <p className="text-sm text-slate-500">Hỏi mình cách sử dụng hệ thống, ví dụ: “Làm sao thêm công trình mới?”</p>}
        {messages.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'text-right' : ''}>
            <div className={`inline-block max-w-[85%] whitespace-pre-wrap rounded-xl px-3 py-2 text-left text-sm ${m.role === 'user' ? 'bg-[#16a34a] text-white' : 'bg-[#eef2f3] text-slate-800'}`}>{m.content}</div>
            {m.role === 'assistant' && m.mode && <div className="mt-0.5 text-[11px] text-slate-500">{m.mode === 'ai' ? 'Trợ lý AI' : 'Trả lời tự động'}</div>}
          </div>
        ))}
        {chat.isPending && <p className="text-sm text-slate-500">Đang trả lời…</p>}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        {suggest && <p className="text-sm">Có vẻ đây là lỗi. <button type="button" className="font-semibold text-[#0a8723] underline" onClick={onReport}>Báo lỗi</button></p>}
      </div>
      <form className="flex gap-2 border-t border-[#eaedf1] p-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <input aria-label="Câu hỏi" value={text} maxLength={SUPPORT_CHAT_MAX_CHARS} onChange={(e) => setText(e.target.value)}
          placeholder="Nhập câu hỏi…" className="min-w-0 flex-1 rounded-lg border border-[#eaedf1] px-3 py-2 text-sm" />
        <button type="submit" disabled={!text.trim() || chat.isPending} className="rounded-lg bg-[#16a34a] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Gửi</button>
      </form>
      <button type="button" onClick={onReport} className="border-t border-[#eaedf1] py-2 text-xs text-slate-600 hover:bg-[#eef2f3]">Gặp lỗi? Báo lỗi</button>
    </div>
  );
}
