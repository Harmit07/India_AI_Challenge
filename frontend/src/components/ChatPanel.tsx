import { Send } from 'lucide-react';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import type { ChatMessage, User } from '../types';

interface Props {
  matchId: string;
  messages: ChatMessage[];
  user: User | null;
  token: string | null;
  onRequireAuth: () => void;
  onMessageAccepted: (msg: ChatMessage) => void;
}

export function ChatPanel({
  matchId,
  messages,
  user,
  token,
  onRequireAuth,
  onMessageAccepted,
}: Props) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [rateLimitSec, setRateLimitSec] = useState<number>(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages.length]);

  useEffect(() => {
    if (rateLimitSec <= 0) return;
    const t = window.setInterval(() => setRateLimitSec((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(t);
  }, [rateLimitSec]);

  const send = async (content: string) => {
    const trimmed = content.trim();
    if (!trimmed) return;
    setErrorMsg(null);
    if (!user || !token) {
      onRequireAuth();
      return;
    }
    if (rateLimitSec > 0) return;
    setSending(true);
    try {
      const res = await api.sendChat(matchId, trimmed, token);
      onMessageAccepted(res.message);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 422) {
          setErrorMsg(String(err.data.reason || 'Message blocked by moderation.'));
        } else if (err.status === 429) {
          const retry = Number(err.data.retryAfterSeconds || err.data.retryAfterHeader || 5);
          setRateLimitSec(Number.isFinite(retry) && retry > 0 ? retry : 5);
        } else if (err.status === 401) {
          onRequireAuth();
        } else {
          setErrorMsg(err.message);
        }
      } else {
        setErrorMsg('Could not send message.');
      }
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void send(text);
  };

  return (
    <section className="kb-card flex h-[500px] flex-col overflow-hidden" aria-label="Fan chat">
      <div
        ref={scrollRef}
        className="flex-1 divide-y divide-[#f5f4f0] overflow-y-auto px-4"
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <p className="text-[13px] font-medium text-[#646862]">No messages yet</p>
            <p className="mt-1 text-[12px] text-[#949891]">Share your thoughts on the match.</p>
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className="anim-panel py-3 text-[13px] leading-snug">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold text-[#1a1d1a]">
                  {m.userName}
                  {m.userRole === 'admin' && (
                    <span className="ml-1.5 text-[10px] font-medium text-[#007aff]">admin</span>
                  )}
                </span>
                <span className="text-[11px] text-[#949891] tabular-nums">
                  {new Date(m.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
              <p className="mt-0.5 text-[#3c403b]">{m.text}</p>
            </div>
          ))
        )}
      </div>

      {(errorMsg || rateLimitSec > 0) && (
        <div
          role="alert"
          className={`anim-panel border-t px-4 py-2 text-[12px] ${
            rateLimitSec > 0
              ? 'border-[#efd7ab] bg-[#fdf5e7] text-[#8a510c]'
              : 'border-[#f4c7c4] bg-[#fdeceb] text-[#a92e27]'
          }`}
        >
          {rateLimitSec > 0
            ? `Slow down — you can send again in ${rateLimitSec}s.`
            : `Blocked (422): ${errorMsg}`}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-[#e5e5ea] bg-[#f9f9fb] p-2.5"
      >
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={300}
          placeholder={user ? 'Write a comment...' : 'Sign in to chat'}
          aria-label="Chat message"
          className="min-w-0 flex-1 rounded-full border border-[#d1d1d6] bg-white px-3.5 py-2 text-[13px] text-black placeholder:text-[#8e8e93] transition focus:border-[#007aff] focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending || rateLimitSec > 0 || (!!user && !text.trim())}
          aria-label="Send message"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#007aff] text-white transition hover:bg-[#0066d6] disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </section>
  );
}
