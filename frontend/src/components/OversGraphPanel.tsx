import { useState } from 'react';
import type { BallEvent, MatchView } from '../types';

interface Props {
  match: MatchView;
  balls: BallEvent[];
}

interface OverPoint {
  over: number;
  runs: number;
  cumulative: number;
  wickets: number;
}

function buildOverSeries(balls: BallEvent[], cycle: number, innings: number): OverPoint[] {
  const byOver = new Map<number, { runs: number; wickets: number }>();
  for (const b of balls) {
    if (b.cycle !== cycle || b.innings !== innings) continue;
    const prev = byOver.get(b.over) || { runs: 0, wickets: 0 };
    byOver.set(b.over, {
      runs: prev.runs + b.totalRuns,
      wickets: prev.wickets + (b.isWicket ? 1 : 0),
    });
  }
  let cum = 0;
  return [...byOver.keys()]
    .sort((a, b) => a - b)
    .map((ov) => {
      const val = byOver.get(ov)!;
      cum += val.runs;
      return { over: ov, runs: val.runs, cumulative: cum, wickets: val.wickets };
    });
}

export function OversGraphPanel({ match, balls }: Props) {
  const [selectedOver, setSelectedOver] = useState<number | null>(null);
  const maxOvers = Math.max(1, match.oversPerInnings || 5);
  const inn1 = buildOverSeries(balls, match.currentCycle, 1);
  const inn2 = buildOverSeries(balls, match.currentCycle, 2);

  const maxCum = Math.max(18, ...inn1.map((p) => p.cumulative), ...inn2.map((p) => p.cumulative));
  const maxOverRuns = Math.max(12, ...inn1.map((p) => p.runs), ...inn2.map((p) => p.runs));

  const W = 520;
  const H = 215;
  const PAD = { top: 20, right: 20, bottom: 30, left: 36 };
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;

  const xFor = (over: number) => PAD.left + (over / maxOvers) * plotW;
  const yFor = (val: number) => PAD.top + plotH - (val / maxCum) * plotH;

  const toPath = (series: OverPoint[]) => {
    if (series.length === 0) return '';
    const pts = [`M ${xFor(0).toFixed(1)} ${yFor(0).toFixed(1)}`];
    for (const p of series) pts.push(`L ${xFor(p.over).toFixed(1)} ${yFor(p.cumulative).toFixed(1)}`);
    return pts.join(' ');
  };

  const toArea = (series: OverPoint[]) => {
    if (series.length === 0) return '';
    const last = series[series.length - 1];
    return `${toPath(series)} L ${xFor(last.over).toFixed(1)} ${yFor(0).toFixed(1)} L ${xFor(0).toFixed(1)} ${yFor(0).toFixed(1)} Z`;
  };

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(maxCum * t));
  const overTicks = Array.from({ length: maxOvers }, (_, i) => i + 1);
  const activeSeries = match.currentInnings === 2 && inn2.length > 0 ? inn2 : inn1;

  const inspInn1 = selectedOver ? inn1.find((p) => p.over === selectedOver) : null;
  const inspInn2 = selectedOver ? inn2.find((p) => p.over === selectedOver) : null;
  const inspActive = selectedOver ? activeSeries.find((p) => p.over === selectedOver) : null;

  return (
    <div className="space-y-4">
      <section className="kb-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[14px] font-semibold text-[#1c1c1e]">Overs</h3>
          <div className="flex items-center gap-4 text-[11.5px] text-[#6e6e73]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#007aff]" /> {match.teamAShort}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#ff9500]" /> {match.teamBShort}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#ff3b30]" /> Wicket
            </span>
          </div>
        </div>

        {/* Interactive tooltip summary bar */}
        <div className="mt-2 min-h-[22px] text-[12px] text-[#6e6e73] tabular-nums">
          {selectedOver && (inspInn1 || inspInn2) ? (
            <div className="anim-panel flex flex-wrap items-center gap-3">
              <span className="font-semibold text-[#1c1c1e]">Over {selectedOver}:</span>
              {inspInn1 && (
                <span>
                  {match.teamAShort} <strong className="text-[#1f6feb]">{inspInn1.cumulative}</strong>{' '}
                  (+{inspInn1.runs}{inspInn1.wickets ? `, ${inspInn1.wickets}W` : ''})
                </span>
              )}
              {inspInn2 && (
                <span>
                  {match.teamBShort} <strong className="text-[#b4690e]">{inspInn2.cumulative}</strong>{' '}
                  (+{inspInn2.runs}{inspInn2.wickets ? `, ${inspInn2.wickets}W` : ''})
                </span>
              )}
            </div>
          ) : (
            <span className="text-[#8e8e93]">Hover or tap any over to inspect score details.</span>
          )}
        </div>

        <div className="mt-2">
          {inn1.length === 0 && inn2.length === 0 ? (
            <p className="py-12 text-center text-[13px] text-[#8e8e93]">
              Chart fills in as overs are bowled.
            </p>
          ) : (
            <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Runs progression chart">
              <defs>
                <linearGradient id="kbInn1" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#007aff" stopOpacity="0.16" />
                  <stop offset="100%" stopColor="#007aff" stopOpacity="0" />
                </linearGradient>
                <linearGradient id="kbInn2" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ff9500" stopOpacity="0.16" />
                  <stop offset="100%" stopColor="#ff9500" stopOpacity="0" />
                </linearGradient>
              </defs>

              {yTicks.map((val) => (
                <g key={val}>
                  <line
                    x1={PAD.left}
                    x2={W - PAD.right}
                    y1={yFor(val)}
                    y2={yFor(val)}
                    stroke="#f0f0f3"
                  />
                  <text x={PAD.left - 8} y={yFor(val) + 4} textAnchor="end" fill="#8e8e93" fontSize="10">
                    {val}
                  </text>
                </g>
              ))}

              {/* Active vertical guide line */}
              {selectedOver !== null && (
                <line
                  x1={xFor(selectedOver)}
                  x2={xFor(selectedOver)}
                  y1={PAD.top}
                  y2={PAD.top + plotH}
                  stroke="#d1d1d6"
                  strokeDasharray="3 3"
                />
              )}

              {overTicks.map((ov) => (
                <text key={ov} x={xFor(ov)} y={H - 8} textAnchor="middle" fill="#8e8e93" fontSize="10">
                  Ov {ov}
                </text>
              ))}

              {inn1.length > 0 && (
                <>
                  <path d={toArea(inn1)} fill="url(#kbInn1)" />
                  <path d={toPath(inn1)} fill="none" stroke="#007aff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                  {inn1.map((p) => (
                    <circle
                      key={`i1-${p.over}`}
                      cx={xFor(p.over)}
                      cy={yFor(p.cumulative)}
                      r={selectedOver === p.over ? 6 : p.wickets > 0 ? 4.8 : 3.4}
                      fill={p.wickets > 0 ? '#ff3b30' : '#007aff'}
                      stroke="#ffffff"
                      strokeWidth="1.8"
                      className="cursor-pointer transition-all"
                      onMouseEnter={() => setSelectedOver(p.over)}
                      onClick={() => setSelectedOver(selectedOver === p.over ? null : p.over)}
                    />
                  ))}
                </>
              )}
              {inn2.length > 0 && (
                <>
                  <path d={toArea(inn2)} fill="url(#kbInn2)" />
                  <path d={toPath(inn2)} fill="none" stroke="#ff9500" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                  {inn2.map((p) => (
                    <circle
                      key={`i2-${p.over}`}
                      cx={xFor(p.over)}
                      cy={yFor(p.cumulative)}
                      r={selectedOver === p.over ? 6 : p.wickets > 0 ? 4.8 : 3.4}
                      fill={p.wickets > 0 ? '#ff3b30' : '#ff9500'}
                      stroke="#ffffff"
                      strokeWidth="1.8"
                      className="cursor-pointer transition-all"
                      onMouseEnter={() => setSelectedOver(p.over)}
                      onClick={() => setSelectedOver(selectedOver === p.over ? null : p.over)}
                    />
                  ))}
                </>
              )}
            </svg>
          )}
        </div>
      </section>

      <section className="kb-card p-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[14px] font-semibold text-[#1c1c1e]">Runs per over</h3>
          <span className="text-[12px] text-[#8e8e93] tabular-nums">
            {inspActive
              ? `Ov ${inspActive.over}: ${inspActive.runs} runs${inspActive.wickets ? `, ${inspActive.wickets}W` : ''}`
              : match.currentInnings === 2 && inn2.length > 0
                ? match.teamB
                : match.teamA}
          </span>
        </div>

        <div
          className="mt-5 grid h-40 items-end gap-4 px-2"
          style={{ gridTemplateColumns: `repeat(${maxOvers}, minmax(0, 1fr))` }}
        >
          {overTicks.map((ov) => {
            const pt = activeSeries.find((p) => p.over === ov);
            const runs = pt?.runs ?? 0;
            const wkts = pt?.wickets ?? 0;
            const pct = pt ? Math.max(10, Math.round((runs / maxOverRuns) * 100)) : 3;
            const isSelected = selectedOver === ov;
            const bar = !pt
              ? 'bg-[#f2f2f7]'
              : runs >= 11
                ? isSelected
                  ? 'bg-[#9438c7]'
                  : 'bg-[#af52de]'
                : isSelected
                  ? 'bg-[#0062cc]'
                  : 'bg-[#007aff]';

            return (
              <button
                key={ov}
                type="button"
                onMouseEnter={() => pt && setSelectedOver(ov)}
                onClick={() => pt && setSelectedOver(selectedOver === ov ? null : ov)}
                className="flex h-full flex-col items-center justify-end gap-1.5 focus:outline-none"
                aria-label={pt ? `Over ${ov}: ${runs} runs, ${wkts} wickets` : `Over ${ov}: not bowled yet`}
              >
                {wkts > 0 && (
                  <div className="flex gap-0.5">
                    {Array.from({ length: wkts }).map((_, i) => (
                      <span
                        key={i}
                        className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#c83a32] text-[9px] font-semibold text-white"
                      >
                        W
                      </span>
                    ))}
                  </div>
                )}
                {pt && (
                  <span className={`text-[11.5px] tabular-nums ${isSelected ? 'font-bold text-[#1c1c1e]' : 'font-medium text-[#6e6e73]'}`}>
                    {runs}
                  </span>
                )}
                <div
                  className={`w-full max-w-[42px] rounded-t-md transition-all duration-300 ${bar}`}
                  style={{ height: `${pct}%` }}
                />
                <span className={`text-[11px] tabular-nums ${isSelected ? 'font-semibold text-[#1c1c1e]' : 'text-[#8e8e93]'}`}>
                  Ov {ov}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
