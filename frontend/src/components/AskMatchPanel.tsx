import { Mic, MicOff, Send } from 'lucide-react';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';

interface QAItem {
  id: number;
  question: string;
  answer: string;
  grounded: boolean;
  refused: boolean;
  sources?: string[];
}

interface Props {
  matchId: string;
}

const SUGGESTIONS = [
  'Who is the top scorer?',
  'Most wickets so far?',
  'Current run rate?',
  'Extras breakdown?',
  'What is the weather?',
];

export function AskMatchPanel({ matchId }: Props) {
  const [question, setQuestion] = useState('');
  const [items, setItems] = useState<QAItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [items.length, loading]);

  const ask = async (rawQ: string) => {
    const q = rawQ.trim();
    if (!q || loading) return;
    setVoiceNotice(null);
    setLoading(true);
    setQuestion('');
    try {
      const res = await api.askMatch(matchId, q);
      setItems((prev) => [
        ...prev,
        {
          id: Date.now(),
          question: q,
          answer: res.answer,
          grounded: res.grounded,
          refused: res.refused,
          sources: res.sources,
        },
      ]);
    } catch (err) {
      setItems((prev) => [
        ...prev,
        {
          id: Date.now(),
          question: q,
          answer: err instanceof ApiError ? err.message : 'Unable to reach match stats service.',
          grounded: false,
          refused: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void ask(question);
  };

  const toggleVoice = () => {
    setVoiceNotice(null);
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
    };
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) {
      setVoiceNotice('Voice input works in Chrome and Safari.');
      return;
    }
    try {
      const rec = new SR();
      rec.lang = 'en-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const transcript = ev.results[0]?.[0]?.transcript || '';
        setListening(false);
        if (transcript.trim()) void ask(transcript);
      };
      rec.onerror = () => {
        setListening(false);
        setVoiceNotice('Could not capture voice.');
      };
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      setVoiceNotice('Voice input unavailable.');
    }
  };

  return (
    <section className="kb-card flex h-[500px] flex-col overflow-hidden" aria-label="Ask the match">
      <div
        ref={listRef}
        className="flex-1 divide-y divide-[#f5f4f0] overflow-y-auto px-4"
        aria-live="polite"
      >
        {items.length === 0 && !loading && (
          <div className="py-5">
            <p className="text-[13.5px] font-medium text-[#1a1d1a]">Ask anything about this match</p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-[#646862]">
              Every answer comes strictly from stored ball data — anything outside it is refused.
            </p>
            <div className="mt-4 flex flex-wrap gap-1.5">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => ask(s)}
                  className="rounded-full bg-[rgba(118,118,128,0.12)] px-3 py-1.5 text-[12px] text-[#3c3c43] transition hover:bg-[rgba(118,118,128,0.18)] hover:text-black"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {items.map((item) => (
          <div key={item.id} className="anim-panel py-3.5 text-[13px]">
            <p className="font-medium text-[#1a1d1a]">{item.question}</p>
            <p
              className={`mt-1.5 leading-relaxed ${
                item.refused ? 'text-[#a05b09]' : 'text-[#4d514b]'
              }`}
            >
              {item.answer}
            </p>
            {item.sources && item.sources.length > 0 && (
              <p className="mt-1.5 text-[11px] text-[#949891]">
                {item.refused ? 'Not in match data' : `Grounded in ${item.sources.join(', ')}`}
              </p>
            )}
          </div>
        ))}

        {loading && (
          <div className="py-4 text-[12.5px] text-[#949891]">Checking match data...</div>
        )}
      </div>

      {voiceNotice && (
        <p className="border-t border-[#efd7ab] bg-[#fdf5e7] px-4 py-1.5 text-[11.5px] text-[#8a510c]">
          {voiceNotice}
        </p>
      )}

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-[#e5e5ea] bg-[#f9f9fb] p-2.5"
      >
        <button
          type="button"
          onClick={toggleVoice}
          aria-label={listening ? 'Stop voice input' : 'Ask by voice'}
          title={listening ? 'Listening...' : 'Ask by voice'}
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition ${
            listening
              ? 'border-[#ff3b30] bg-[#ff3b30] text-white'
              : 'border-[#d1d1d6] bg-white text-[#3c3c43] hover:text-black'
          }`}
        >
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={400}
          placeholder={listening ? 'Listening...' : 'Ask about stats or players...'}
          aria-label="Ask a question about the match"
          className="min-w-0 flex-1 rounded-full border border-[#d1d1d6] bg-white px-3.5 py-2 text-[13px] text-black placeholder:text-[#8e8e93] transition focus:border-[#007aff] focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          aria-label="Ask question"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#007aff] text-white transition hover:bg-[#0066d6] disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </section>
  );
}
