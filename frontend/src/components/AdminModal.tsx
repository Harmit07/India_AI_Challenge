import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import type { MatchView } from '../types';

interface Props {
  open: boolean;
  match: MatchView;
  token: string;
  onClose: () => void;
  onRefresh: () => void;
}

const SPEED_PRESETS = [
  { label: '2.5s', sub: 'Eval', ms: 2500 },
  { label: '~8s', sub: 'Brisk', ms: 8000 },
  { label: '~20s', sub: 'Real-time', ms: 20000 },
  { label: '~30s', sub: 'Calm', ms: 30000 },
];

export function AdminModal({ open, match, token, onClose, onRefresh }: Props) {
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [activeIntervalMs, setActiveIntervalMs] = useState<number>(match.simulatorBaseIntervalMs || 2500);

  useEffect(() => {
    if (match.simulatorBaseIntervalMs) {
      setActiveIntervalMs(match.simulatorBaseIntervalMs);
    }
  }, [match.simulatorBaseIntervalMs]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const run = async (action: 'step' | 'start' | 'stop' | 'reset', count = 1) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      await api.simulate(match.id, action, token, count);
      setStatusMsg(
        action === 'step'
          ? `Simulated ${count} ball(s).`
          : action === 'start'
            ? 'Simulator resumed.'
            : action === 'stop'
              ? 'Simulator paused.'
              : 'Started a new match cycle.'
      );
      onRefresh();
    } catch (err) {
      setStatusMsg(err instanceof ApiError ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const setSpeed = async (ms: number, label: string) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      await api.simulate(match.id, 'speed', token, 1, ms);
      setActiveIntervalMs(ms);
      setStatusMsg(`Ball pace set to ${label}.`);
    } catch (err) {
      setStatusMsg(err instanceof ApiError ? err.message : 'Failed to update pace.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1a1d1a]/30 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="kb-card anim-modal w-full max-w-sm p-6">
        <div className="flex items-center justify-between">
          <h2 id="admin-modal-title" className="text-[16px] font-semibold text-[#1a1d1a]">
            Match controls
          </h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded-full p-1 text-[#8e8e93] transition hover:bg-[#f2f2f7] hover:text-black"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex justify-between rounded-xl bg-[#f2f2f7] px-4 py-2.5 text-[12px] text-[#6e6e73] tabular-nums">
          <span>Cycle <strong className="text-[#1a1d1a]">#{match.currentCycle}</strong></span>
          <span>Seq <strong className="text-[#1a1d1a]">#{match.currentSeq}</strong></span>
          <span className="font-medium text-[#248a3d]">
            {match.simulatorRunning ? 'Auto' : 'Paused'}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 text-[13px]">
          <button
            disabled={busy}
            onClick={() => run('step', 1)}
            className="rounded-xl border border-[#d1d1d6] py-2 font-medium text-black transition hover:bg-[#f2f2f7] disabled:opacity-40"
          >
            +1 ball
          </button>
          <button
            disabled={busy}
            onClick={() => run('step', 6)}
            className="rounded-xl border border-[#d1d1d6] py-2 font-medium text-black transition hover:bg-[#f2f2f7] disabled:opacity-40"
          >
            +6 balls
          </button>
          <button
            disabled={busy}
            onClick={() => run(match.simulatorRunning ? 'stop' : 'start')}
            className="rounded-xl border border-[#d1d1d6] py-2 font-medium text-black transition hover:bg-[#f2f2f7] disabled:opacity-40"
          >
            {match.simulatorRunning ? 'Pause' : 'Resume'}
          </button>
          <button
            disabled={busy}
            onClick={() => run('reset')}
            className="rounded-lg border border-[#f0cbc9] py-2 font-medium text-[#c83a32] transition hover:bg-[#fdeceb] disabled:opacity-40"
          >
            New cycle
          </button>
        </div>

        <div className="mt-5">
          <p className="mb-2 text-[11.5px] font-medium text-[#646862]">
            Ball pace <span className="text-[#949891]">(random natural timing above 3s)</span>
          </p>
          <div className="grid grid-cols-4 gap-1.5">
            {SPEED_PRESETS.map((p) => (
              <button
                key={p.ms}
                disabled={busy}
                onClick={() => setSpeed(p.ms, `${p.label} (${p.sub})`)}
                className={`rounded-lg py-1.5 text-[12px] font-medium tabular-nums transition disabled:opacity-40 ${
                  activeIntervalMs === p.ms
                    ? 'bg-[#007aff] text-white'
                    : 'bg-[#f2f2f7] text-[#3c3c43] hover:bg-[#e5e5ea]'
                }`}
              >
                <div>{p.label}</div>
                <div className={`text-[10px] font-normal ${activeIntervalMs === p.ms ? 'text-white/75' : 'text-[#949891]'}`}>
                  {p.sub}
                </div>
              </button>
            ))}
          </div>
        </div>

        {statusMsg && <p className="mt-4 anim-panel text-[12.5px] text-[#646862]">{statusMsg}</p>}
      </div>
    </div>
  );
}
