import { useState } from 'react';
import type { MatchView, Scorecard } from '../types';

interface Props {
  match: MatchView;
  isOffline: boolean;
  cachedAt: string | null;
}

export function ScorecardPanel({ match, isOffline, cachedAt }: Props) {
  const inningsList = match.inningsScorecards || [match.scorecard];
  const [selectedIdx, setSelectedIdx] = useState<number>(inningsList.length - 1);
  const safeIdx = Math.min(selectedIdx, inningsList.length - 1);
  const sc: Scorecard = inningsList[safeIdx] || match.scorecard;

  return (
    <div className="space-y-4">
      {isOffline && (
        <div className="rounded-xl border border-[#efd7ab] bg-[#fdf5e7] px-4 py-2.5 text-[12.5px] text-[#8a510c]">
          Cached offline scorecard{cachedAt ? ` · ${new Date(cachedAt).toLocaleTimeString()}` : ''}
        </div>
      )}

      {inningsList.length > 1 && (
        <div className="inline-flex rounded-xl bg-[rgba(118,118,128,0.12)] p-1" role="tablist">
          {inningsList.map((inn, idx) => (
            <button
              key={inn.innings}
              role="tab"
              aria-selected={safeIdx === idx}
              onClick={() => setSelectedIdx(idx)}
              className={`rounded-lg px-3.5 py-1.5 text-[12.5px] font-medium transition-all ${
                safeIdx === idx
                  ? 'bg-white text-[#1a1d1a] shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                  : 'text-[#646862] hover:text-[#1a1d1a]'
              }`}
            >
              {inn.battingTeam} · {inn.runs}/{inn.wickets} ({inn.overs})
            </button>
          ))}
        </div>
      )}

      {/* Batting */}
      <section className="kb-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#e5e5ea] px-5 py-3.5">
          <h3 className="text-[14px] font-semibold text-[#1a1d1a]">{sc.battingTeam}</h3>
          <span className="text-[13px] font-semibold text-[#007aff] tabular-nums">
            {sc.runs}/{sc.wickets}{' '}
            <span className="font-normal text-[#949891]">({sc.overs} ov)</span>
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] text-left text-[13px] tabular-nums">
            <thead>
              <tr className="border-b border-[#e5e5ea]/70 text-[11px] font-medium uppercase tracking-wider text-[#8e8e93]">
                <th className="py-2.5 pl-5 font-medium">Batter</th>
                <th className="py-2.5 font-medium text-right">R</th>
                <th className="py-2.5 font-medium text-right">B</th>
                <th className="py-2.5 font-medium text-right">4s</th>
                <th className="py-2.5 font-medium text-right">6s</th>
                <th className="py-2.5 pr-5 font-medium text-right">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f5f4f0]">
              {sc.batting.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#949891]">
                    No batting figures yet.
                  </td>
                </tr>
              ) : (
                sc.batting.map((b) => (
                  <tr key={b.name} className="transition-colors hover:bg-[#faf9f6]">
                    <td className="py-2.5 pl-5">
                      <div className="font-medium text-[#1a1d1a]">
                        {b.name}
                        {sc.striker === b.name && !b.out && sc.innings === match.currentInnings && (
                          <span className="ml-0.5 text-[#007aff]">*</span>
                        )}
                      </div>
                      <div className="text-[11.5px] text-[#949891]">
                        {b.out ? b.dismissal : 'not out'}
                      </div>
                    </td>
                    <td className="py-2.5 text-right font-semibold text-[#1a1d1a]">{b.runs}</td>
                    <td className="py-2.5 text-right text-[#646862]">{b.balls}</td>
                    <td className="py-2.5 text-right text-[#646862]">{b.fours}</td>
                    <td className="py-2.5 text-right text-[#646862]">{b.sixes}</td>
                    <td className="py-2.5 pr-5 text-right text-[#646862]">{b.strikeRate.toFixed(1)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e5e5ea] bg-[#f9f9fb] px-5 py-2.5 text-[12px] text-[#6e6e73] tabular-nums">
          <span>
            Extras <strong className="font-semibold text-[#1a1d1a]">{sc.extras}</strong> (b{' '}
            {sc.extrasBreakdown.byes}, lb {sc.extrasBreakdown.legByes}, wd{' '}
            {sc.extrasBreakdown.wides}, nb {sc.extrasBreakdown.noBalls})
          </span>
          <span>
            Run rate <strong className="font-semibold text-[#1a1d1a]">{sc.runRate.toFixed(2)}</strong>
          </span>
        </div>
      </section>

      {sc.fallOfWickets.length > 0 && (
        <section className="kb-card p-5">
          <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[#949891]">
            Fall of wickets
          </h4>
          <div className="mt-2.5 flex flex-wrap gap-2 text-[12px] text-[#4d514b] tabular-nums">
            {sc.fallOfWickets.map((w) => (
              <span key={w.wicketNumber} className="rounded-lg bg-[#f2f2f7] px-2.5 py-1">
                {w.score}-{w.wicketNumber} {w.batter} ({w.overLabel})
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Bowling */}
      <section className="kb-card overflow-hidden">
        <div className="border-b border-[#e5e5ea] px-5 py-3.5">
          <h3 className="text-[14px] font-semibold text-[#1a1d1a]">{sc.bowlingTeam} bowling</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[380px] text-left text-[13px] tabular-nums">
            <thead>
              <tr className="border-b border-[#e5e5ea]/70 text-[11px] font-medium uppercase tracking-wider text-[#8e8e93]">
                <th className="py-2.5 pl-5 font-medium">Bowler</th>
                <th className="py-2.5 font-medium text-right">O</th>
                <th className="py-2.5 font-medium text-right">R</th>
                <th className="py-2.5 font-medium text-right">W</th>
                <th className="py-2.5 pr-5 font-medium text-right">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f5f4f0]">
              {sc.bowling.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-[#949891]">
                    No bowling figures yet.
                  </td>
                </tr>
              ) : (
                sc.bowling.map((bw) => (
                  <tr key={bw.name} className="transition-colors hover:bg-[#faf9f6]">
                    <td className="py-2.5 pl-5 font-medium text-[#1a1d1a]">{bw.name}</td>
                    <td className="py-2.5 text-right text-[#646862]">{bw.overs}</td>
                    <td className="py-2.5 text-right text-[#646862]">{bw.runs}</td>
                    <td className="py-2.5 text-right font-semibold text-[#007aff]">{bw.wickets}</td>
                    <td className="py-2.5 pr-5 text-right text-[#646862]">{bw.economy.toFixed(2)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
