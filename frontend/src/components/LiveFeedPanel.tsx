import { useState } from 'react';
import type { BallEvent, InningsSummary } from '../types';
import { badgeClass } from '../utils';

interface Props {
  balls: BallEvent[];
  summaries: InningsSummary[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

type FeedFilter = 'all' | 'boundaries' | 'wickets';

export function LiveFeedPanel({ balls, summaries, loading, error, onRetry }: Props) {
  const [filter, setFilter] = useState<FeedFilter>('all');

  if (loading && balls.length === 0) {
    return (
      <div className="kb-card divide-y divide-[#e5e5ea]" aria-busy="true">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="p-4">
            <div className="h-3.5 w-2/5 animate-pulse rounded bg-[#f2f2f7]" />
            <div className="mt-2.5 h-3.5 w-11/12 animate-pulse rounded bg-[#f2f2f7]" />
          </div>
        ))}
      </div>
    );
  }

  if (error && balls.length === 0) {
    return (
      <div className="kb-card p-8 text-center">
        <p className="text-[13.5px] text-[#646862]">{error}</p>
        <button
          onClick={onRetry}
          className="mt-3 rounded-full bg-[#007aff] px-4 py-2 text-[12.5px] font-medium text-white hover:bg-[#0066d6]"
        >
          Try again
        </button>
      </div>
    );
  }

  if (balls.length === 0) {
    return (
      <div className="kb-card p-10 text-center">
        <p className="text-[14px] font-medium text-[#1a1d1a]">Waiting for the first ball</p>
        <p className="mt-1 text-[12.5px] text-[#949891]">
          Live deliveries arrive automatically in real time.
        </p>
      </div>
    );
  }

  const overMap = new Map<string, BallEvent[]>();
  for (const b of balls) {
    const key = `${b.cycle}-${b.innings}-${b.over}`;
    const list = overMap.get(key) || [];
    list.push(b);
    overMap.set(key, list);
  }

  const ordered = [...balls]
    .sort((a, b) => b.seq - a.seq)
    .filter((b) => {
      if (filter === 'boundaries') return b.runsOffBat === 4 || b.runsOffBat === 6;
      if (filter === 'wickets') return b.isWicket;
      return true;
    });

  return (
    <div className="space-y-3">
      {/* Subtle Filter Switch */}
      <div className="flex items-center gap-1.5" role="group" aria-label="Filter deliveries">
        {(
          [
            { id: 'all', label: 'All balls' },
            { id: 'boundaries', label: 'Boundaries' },
            { id: 'wickets', label: 'Wickets' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            onClick={() => setFilter(item.id)}
            className={`rounded-full px-3 py-1 text-[12px] font-medium transition-all duration-150 ${
              filter === item.id
                ? 'bg-[#007aff] text-white'
                : 'bg-[rgba(118,118,128,0.12)] text-[#3c3c43] hover:bg-[rgba(118,118,128,0.18)]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* G2: Clean Innings Summaries */}
      {filter === 'all' && summaries.length > 0 && (
        <div className="space-y-3">
          {[...summaries].reverse().map((s) => (
            <div key={`${s.innings}-${s.title}`} className="kb-card anim-panel p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#007aff]">
                Innings recap
              </div>
              <h3 className="mt-1 text-[15px] font-semibold text-[#1a1d1a]">{s.title}</h3>
              <ul className="mt-2 space-y-1 text-[13px] text-[#4d514b]">
                {s.highlights.map((h, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[#007aff]" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {ordered.length === 0 ? (
        <div className="kb-card p-8 text-center text-[13px] text-[#646862]">
          No {filter} recorded yet.
        </div>
      ) : (
        <div className="kb-card divide-y divide-[#e5e5ea]/70 overflow-hidden">
          {ordered.map((ball, idx) => {
            const showOverSummary = filter === 'all' && ball.isLegal && ball.ballInOver === 6;
            const overKey = `${ball.cycle}-${ball.innings}-${ball.over}`;
            const overBalls = showOverSummary
              ? [...(overMap.get(overKey) || [])].sort((a, b) => a.seq - b.seq)
              : [];
            const overRuns = overBalls.reduce((sum, b) => sum + b.totalRuns, 0);

            return (
              <div key={ball.seq}>
                {showOverSummary && (
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[#f2f2f7]/80 px-4 py-2.5 text-[12px] tabular-nums">
                    <div className="flex items-center gap-2.5 text-[#646862]">
                      <span className="font-semibold text-[#1a1d1a]">End of over {ball.over}</span>
                      <span>·</span>
                      <span>{overRuns} runs</span>
                      <span>·</span>
                      <span className="font-medium text-[#1a1d1a]">
                        {ball.battingTeam} {ball.scorecard.runs}/{ball.scorecard.wickets}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {overBalls.map((ob) => (
                        <span
                          key={ob.seq}
                          className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] ${badgeClass(
                            ob.badge
                          )}`}
                        >
                          {ob.badge}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div
                  className={`flex items-start gap-3.5 px-4 py-3.5 transition-colors hover:bg-[#faf9f6] ${
                    idx === 0 ? 'anim-ball-arrive' : ''
                  }`}
                >
                  <div className="flex w-10 shrink-0 flex-col items-center gap-1.5 pt-0.5 tabular-nums">
                    <span className="text-[11.5px] font-medium text-[#646862]">{ball.overLabel}</span>
                    <span
                      className={`inline-flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-[11px] ${badgeClass(
                        ball.badge
                      )}`}
                    >
                      {ball.badge}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] font-medium text-[#646862]">
                      {ball.bowler} <span className="text-[#a8aba5]">to</span>{' '}
                      <span className="text-[#1a1d1a]">{ball.batter}</span>
                    </p>
                    <p className="mt-1 text-[14px] leading-[1.55] text-[#1a1d1a]">
                      {ball.commentary}
                    </p>
                    {ball.replayed && (
                      <span className="mt-1 inline-block text-[11px] text-[#949891]">
                        Synced from reconnect
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
