import { useState } from 'react';
import { api, ApiError } from '../api';
import type { LeaderboardEntry, MatchView, Prediction, PredictionBucket, User } from '../types';

interface Props {
  match: MatchView;
  user: User | null;
  token: string | null;
  predictions: Prediction[];
  leaderboard: LeaderboardEntry[];
  onRequireAuth: () => void;
  onRefresh: () => void;
}

const BUCKETS: { value: PredictionBucket; label: string; sub: string }[] = [
  { value: '0-5', label: '0–5', sub: 'Quiet over' },
  { value: '6-10', label: '6–10', sub: 'Steady over' },
  { value: '11+', label: '11+', sub: 'Big over' },
];

export function PredictionsPanel({
  match,
  user,
  token,
  predictions,
  leaderboard,
  onRequireAuth,
  onRefresh,
}: Props) {
  const defaultOver = match.nextOpenOver || Math.min(match.oversPerInnings, (match.scorecard.currentOver || 0) + 1);
  const [selectedInnings, setSelectedInnings] = useState<number>(match.currentInnings || 1);
  const [selectedOver, setSelectedOver] = useState<number>(defaultOver);
  const [submitting, setSubmitting] = useState<PredictionBucket | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const isOverAlreadyPredicted = (inn: number, over: number) =>
    predictions.some((p) => p.cycle === match.currentCycle && p.innings === inn && p.over === over);

  const isOverLocked = (inn: number, over: number) => {
    if (match.status === 'COMPLETED') return true;
    if (match.currentInnings > inn) return true;
    if (match.currentInnings === inn && over < match.nextOpenOver) return true;
    return false;
  };

  const handlePredict = async (bucket: PredictionBucket) => {
    setFeedback(null);
    if (!user || !token) {
      onRequireAuth();
      return;
    }
    setSubmitting(bucket);
    try {
      await api.submitPrediction(match.id, selectedInnings, selectedOver, bucket, token);
      setFeedback({
        type: 'ok',
        text: `Locked "${bucket}" for Innings ${selectedInnings}, Over ${selectedOver}.`,
      });
      onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Could not save prediction.',
      });
    } finally {
      setSubmitting(null);
    }
  };

  const overChoices = Array.from({ length: match.oversPerInnings }, (_, i) => i + 1);
  const activeLocked = isOverLocked(selectedInnings, selectedOver);
  const activePredicted = isOverAlreadyPredicted(selectedInnings, selectedOver);

  return (
    <div className="space-y-4">
      <section className="kb-card p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-[14px] font-semibold text-[#1a1d1a]">Predict next over</h3>
          <span className="text-[12px] text-[#949891]">+10 exact · +3 adjacent</span>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-4 text-[12.5px]">
          <div className="inline-flex rounded-lg bg-[rgba(118,118,128,0.12)] p-0.5">
            {[1, 2].map((inn) => (
              <button
                key={inn}
                disabled={match.currentInnings > inn}
                onClick={() => setSelectedInnings(inn)}
                className={`rounded-md px-3 py-1 font-medium transition-all disabled:opacity-40 ${
                  selectedInnings === inn
                    ? 'bg-white text-[#1a1d1a] shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                    : 'text-[#646862]'
                }`}
              >
                Inn {inn}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {overChoices.map((ov) => {
              const locked = isOverLocked(selectedInnings, ov);
              const selected = selectedOver === ov;
              return (
                <button
                  key={ov}
                  onClick={() => setSelectedOver(ov)}
                  className={`rounded-lg px-2.5 py-1 font-medium tabular-nums transition-all ${
                    selected
                      ? 'bg-[#007aff] text-white'
                      : locked
                        ? 'bg-[#f2f2f7] text-[#aeaeb2]'
                        : 'bg-[rgba(118,118,128,0.12)] text-[#3c3c43] hover:bg-[rgba(118,118,128,0.18)]'
                  }`}
                >
                  Ov {ov}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2.5">
          {BUCKETS.map((b) => (
            <button
              key={b.value}
              disabled={activeLocked || activePredicted || submitting !== null}
              onClick={() => handlePredict(b.value)}
              className={`rounded-xl border px-3 py-4 text-center transition-all duration-150 ${
                activeLocked || activePredicted
                  ? 'cursor-not-allowed border-[#e5e5ea] bg-[#f2f2f7] text-[#aeaeb2]'
                  : 'border-[#e5e5ea] bg-white text-black hover:-translate-y-0.5 hover:border-[#007aff] hover:bg-[#007aff]/[0.05] active:translate-y-0'
              }`}
            >
              <div className="text-[18px] font-semibold tabular-nums">{b.label}</div>
              <div className="mt-0.5 text-[11.5px] text-[#949891]">
                {submitting === b.value ? 'Saving...' : b.sub}
              </div>
            </button>
          ))}
        </div>

        {activeLocked && (
          <p className="mt-3 text-[12.5px] text-[#949891]">
            Over {selectedOver} has started — choose an upcoming over.
          </p>
        )}
        {!activeLocked && activePredicted && (
          <p className="mt-3 text-[12.5px] font-medium text-[#248a3d]">
            Your pick for Over {selectedOver} is locked in.
          </p>
        )}
        {!user && (
          <p className="mt-3 text-[12.5px] text-[#646862]">
            <button onClick={onRequireAuth} className="font-semibold text-[#007aff] hover:underline">
              Sign in
            </button>{' '}
            to save picks and climb the leaderboard.
          </p>
        )}
        {feedback && (
          <p
            role="status"
            className={`mt-3 anim-panel text-[12.5px] font-medium ${
              feedback.type === 'ok' ? 'text-[#248a3d]' : 'text-[#ff3b30]'
            }`}
          >
            {feedback.text}
          </p>
        )}
      </section>

      {user && predictions.length > 0 && (
        <section className="kb-card overflow-hidden">
          <div className="border-b border-[#e5e5ea] px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-[#8e8e93]">
            Your picks
          </div>
          <ul className="divide-y divide-[#f5f4f0] text-[13px] tabular-nums">
            {predictions.slice(0, 6).map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 px-5 py-2.5">
                <span className="text-[#4d514b]">
                  Inn {p.innings}, Over {p.over} ·{' '}
                  <strong className="font-semibold text-[#1a1d1a]">{p.bucket}</strong>
                </span>
                {p.status === 'PENDING' ? (
                  <span className="text-[12px] text-[#949891]">Pending</span>
                ) : (
                  <span
                    className={`text-[12px] font-semibold ${
                      p.points === 10
                        ? 'text-[#248a3d]'
                        : p.points === 3
                          ? 'text-[#a05b09]'
                          : 'text-[#949891]'
                    }`}
                  >
                    {p.actualRuns} runs · +{p.points}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="kb-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#e5e5ea] px-5 py-3.5">
          <h3 className="text-[14px] font-semibold text-[#1a1d1a]">Leaderboard</h3>
          <span className="text-[12px] text-[#949891] tabular-nums">{leaderboard.length} fans</span>
        </div>
        {leaderboard.length === 0 ? (
          <p className="px-5 py-8 text-center text-[13px] text-[#949891]">
            No predictions scored yet.
          </p>
        ) : (
          <ul className="divide-y divide-[#f5f4f0] text-[13px] tabular-nums">
            {leaderboard.map((row) => (
              <li
                key={row.userId}
                className={`flex items-center justify-between px-5 py-3 transition-colors ${
                  user?.id === row.userId ? 'bg-[#007aff]/[0.06]' : 'hover:bg-[#f9f9fb]'
                }`}
              >
                <div className="flex items-center gap-3.5">
                  <span className="w-5 text-[12px] font-semibold text-[#949891]">{row.rank}</span>
                  <div>
                    <div className="font-medium text-[#1a1d1a]">
                      {row.name}
                      {user?.id === row.userId && (
                        <span className="ml-1.5 text-[11px] font-normal text-[#007aff]">you</span>
                      )}
                    </div>
                    <div className="text-[11.5px] text-[#949891]">
                      {row.exactHits} exact · {row.adjacentHits} close
                    </div>
                  </div>
                </div>
                <span className="text-[15px] font-semibold text-[#1a1d1a]">{row.points}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
