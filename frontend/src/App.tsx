import {
  Activity,
  BarChart3,
  Bell,
  BellOff,
  ClipboardList,
  LogOut,
  MessageSquare,
  Sparkles,
  Target,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, buildWsUrl } from './api';
import { AdminModal } from './components/AdminModal';
import { AskMatchPanel } from './components/AskMatchPanel';
import { AuthModal } from './components/AuthModal';
import { ChatPanel } from './components/ChatPanel';
import { LiveFeedPanel } from './components/LiveFeedPanel';
import { OversGraphPanel } from './components/OversGraphPanel';
import { PredictionsPanel } from './components/PredictionsPanel';
import { ScorecardPanel } from './components/ScorecardPanel';
import { TeamCrest } from './components/TeamCrest';
import type {
  BallEvent,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchView,
  Prediction,
  User,
} from './types';
import {
  badgeClass,
  playWicketChime,
  requestNotificationPermission,
  showWicketNotification,
} from './utils';

type Tab = 'live' | 'scorecard' | 'graphs' | 'predict' | 'chat' | 'ask';
type WsState = 'connecting' | 'live' | 'replaying' | 'reconnecting' | 'offline';
type EventRibbon = { kind: 'four' | 'six' | 'wicket'; label: string } | null;
type ScoreFlashKind = 'runs' | 'six' | 'wicket';

const CACHE_KEY_PREFIX = 'krikbuzz_offline_match_';
const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';
const MATCH_ID = 'demo';

interface PartnershipInfo {
  runs: number;
  balls: number;
  batterA: string;
  runsA: number;
  batterB: string;
  runsB: number;
  extras: number;
}

function computeCurrentPartnership(
  balls: BallEvent[],
  cycle: number,
  innings: number,
  striker: string | null,
  nonStriker: string | null
): PartnershipInfo | null {
  if (!striker && !nonStriker) return null;
  const innBalls = balls
    .filter((b) => b.cycle === cycle && b.innings === innings)
    .sort((a, b) => a.seq - b.seq);

  let startIdx = 0;
  for (let i = innBalls.length - 1; i >= 0; i--) {
    if (innBalls[i].isWicket) {
      startIdx = i + 1;
      break;
    }
  }
  const stand = innBalls.slice(startIdx);
  if (stand.length === 0) return null;

  const nameA = striker || stand[stand.length - 1].batter;
  const nameB = nonStriker || stand[stand.length - 1].nonStriker;
  let runs = 0;
  let legalCount = 0;
  let runsA = 0;
  let runsB = 0;
  let extras = 0;

  for (const b of stand) {
    runs += b.totalRuns;
    extras += b.extras;
    if (b.isLegal) legalCount++;
    if (b.batter === nameA) runsA += b.runsOffBat;
    else if (b.batter === nameB) runsB += b.runsOffBat;
  }

  return {
    runs,
    balls: legalCount,
    batterA: nameA,
    runsA,
    batterB: nameB,
    runsB,
    extras,
  };
}

export default function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState<User | null>(() => {
    try {
      const raw = localStorage.getItem(USER_KEY);
      return raw ? (JSON.parse(raw) as User) : null;
    } catch {
      return null;
    }
  });

  const [match, setMatch] = useState<MatchView | null>(null);
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [summaries, setSummaries] = useState<InningsSummary[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wsState, setWsState] = useState<WsState>('connecting');
  const [lastSeq, setLastSeq] = useState<number>(0);
  const [isOffline, setIsOffline] = useState<boolean>(!navigator.onLine);
  const [cachedAt, setCachedAt] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<Tab>('live');
  const [sideTab, setSideTab] = useState<'chat' | 'ask'>('chat');
  const [authOpen, setAuthOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [ribbon, setRibbon] = useState<EventRibbon>(null);
  const [scoreFlash, setScoreFlash] = useState<ScoreFlashKind>('runs');
  const [showMiniBar, setShowMiniBar] = useState(false);
  const [lastBallAt, setLastBallAt] = useState<number>(Date.now());
  const [nowMs, setNowMs] = useState<number>(Date.now());

  const lastSeqRef = useRef<number>(0);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const heroRef = useRef<HTMLElement | null>(null);
  const alertsEnabledRef = useRef(false);
  alertsEnabledRef.current = alertsEnabled;

  // Sticky mini-scorebar when scrolling past scoreboard card
  useEffect(() => {
    const onScroll = () => {
      if (!heroRef.current) return;
      setShowMiniBar(heroRef.current.getBoundingClientRect().bottom < 56);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(t);
  }, []);

  const cacheMatchSnapshot = useCallback((m: MatchView) => {
    const now = new Date().toISOString();
    try {
      localStorage.setItem(CACHE_KEY_PREFIX + m.id, JSON.stringify({ match: m, cachedAt: now }));
      setCachedAt(now);
    } catch {
      // storage full
    }
  }, []);

  const loadOfflineCache = useCallback(() => {
    try {
      const raw = localStorage.getItem(CACHE_KEY_PREFIX + MATCH_ID);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as { match: MatchView; cachedAt: string };
      setMatch(parsed.match);
      setCachedAt(parsed.cachedAt);
      if (parsed.match.recentBalls) setBalls(parsed.match.recentBalls);
      return true;
    } catch {
      return false;
    }
  }, []);

  const refreshAuxData = useCallback(
    async (activeToken?: string | null) => {
      try {
        const [lbRes, chatRes] = await Promise.all([
          api.getLeaderboard(MATCH_ID),
          api.getChat(MATCH_ID),
        ]);
        setLeaderboard(lbRes.leaderboard);
        setChatMessages(chatRes.messages);
        const tk = activeToken !== undefined ? activeToken : token;
        if (tk) {
          const myPreds = await api.getMyPredictions(MATCH_ID, tk);
          setPredictions(myPreds.predictions);
        }
      } catch {
        // non-fatal
      }
    },
    [token]
  );

  const hydrateMatch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const m = await api.getMatch(MATCH_ID);
      setMatch(m);
      cacheMatchSnapshot(m);
      if (m.inningsSummaries) setSummaries(m.inningsSummaries);
      if (m.recentBalls && m.recentBalls.length > 0) {
        setBalls(m.recentBalls);
        const maxS = Math.max(...m.recentBalls.map((b) => b.seq));
        lastSeqRef.current = maxS;
        setLastSeq(maxS);
      } else {
        lastSeqRef.current = m.currentSeq || 0;
        setLastSeq(m.currentSeq || 0);
      }
      await refreshAuxData();
    } catch {
      if (!loadOfflineCache()) {
        setError('Unable to reach the live match server.');
      }
    } finally {
      setLoading(false);
    }
  }, [cacheMatchSnapshot, loadOfflineCache, refreshAuxData]);

  useEffect(() => {
    if (!token) return;
    api
      .me(token)
      .then((res) => {
        setUser(res.user);
        localStorage.setItem(USER_KEY, JSON.stringify(res.user));
      })
      .catch(() => {
        setToken(null);
        setUser(null);
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
      });
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => {
      setIsOffline(true);
      setWsState('offline');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const showRibbon = useCallback((kind: 'four' | 'six' | 'wicket', label: string) => {
    setRibbon({ kind, label });
    window.setTimeout(() => setRibbon((curr) => (curr?.label === label ? null : curr)), 2800);
  }, []);

  useEffect(() => {
    let disposed = false;

    const connectWs = (isReconnect: boolean) => {
      if (disposed) return;
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }

      const sinceArg = isReconnect
        ? lastSeqRef.current
        : lastSeqRef.current > 0
          ? lastSeqRef.current
          : null;
      setWsState(isReconnect ? 'replaying' : 'connecting');

      const ws = new WebSocket(buildWsUrl(MATCH_ID, sinceArg));
      wsRef.current = ws;

      ws.onopen = () => {
        if (!disposed) setWsState(isReconnect ? 'replaying' : 'live');
      };

      ws.onmessage = (event) => {
        if (disposed) return;
        try {
          const data = JSON.parse(event.data as string) as Record<string, unknown>;
          const type = String(data.type || '');

          if (type === 'connected' || type === 'replay_complete') {
            setWsState('live');
            return;
          }

          if (type === 'ball') {
            const ball = data as unknown as BallEvent;
            if (ball.seq > lastSeqRef.current) {
              lastSeqRef.current = ball.seq;
              setLastSeq(ball.seq);
            }
            setBalls((prev) => {
              if (prev.some((b) => b.seq === ball.seq)) return prev;
              return [...prev, ball].sort((a, b) => a.seq - b.seq).slice(-80);
            });

            if (!ball.replayed) {
              setLastBallAt(Date.now());
              if (ball.isWicket) {
                setScoreFlash('wicket');
                const text = `Wicket · ${ball.dismissedBatter || ball.batter} (${ball.wicketType || 'out'})`;
                showRibbon('wicket', text);
                if (alertsEnabledRef.current) {
                  playWicketChime();
                  showWicketNotification('Wicket · Krikbuzz Live', `${text} off ${ball.bowler}`);
                }
              } else if (ball.runsOffBat === 6) {
                setScoreFlash('six');
                showRibbon('six', `Six · ${ball.batter}`);
              } else if (ball.runsOffBat === 4) {
                setScoreFlash('runs');
                showRibbon('four', `Four · ${ball.batter}`);
              } else {
                setScoreFlash('runs');
              }
            }
            return;
          }

          if (type === 'commentary_update') {
            const seq = Number(data.seq);
            const commentary = String(data.commentary || '');
            const source = String(data.source || 'ai');
            setBalls((prev) =>
              prev.map((b) => (b.seq === seq ? { ...b, commentary, commentarySource: source } : b))
            );
            return;
          }

          if (type === 'scorecard') {
            const view = data as unknown as MatchView;
            setMatch((prev) => {
              const merged = { ...(prev || {}), ...view } as MatchView;
              cacheMatchSnapshot(merged);
              return merged;
            });
            return;
          }

          if (type === 'chat') {
            const msg = data.message as ChatMessage;
            if (msg) {
              setChatMessages((prev) =>
                prev.some((m) => m.id === msg.id) ? prev : [...prev, msg].slice(-100)
              );
            }
            return;
          }

          if (type === 'leaderboard') {
            setLeaderboard((data.leaderboard as LeaderboardEntry[]) || []);
            return;
          }

          if (type === 'prediction_scored') {
            void refreshAuxData();
            return;
          }

          if (type === 'innings_summary') {
            const summary = data.summary as { title: string; highlights: string[]; source: string };
            const innings = Number(data.innings || 1);
            if (summary) {
              setSummaries((prev) =>
                prev.some((s) => s.innings === innings && s.title === summary.title)
                  ? prev
                  : [...prev, { innings, ...summary }]
              );
            }
            return;
          }

          if (type === 'simulator_config') {
            const interval = Number(data.intervalMs);
            const running =
              typeof data.simulatorRunning === 'boolean' ? data.simulatorRunning : undefined;
            setMatch((prev) =>
              prev
                ? {
                    ...prev,
                    ...(Number.isFinite(interval) ? { simulatorIntervalMs: interval } : {}),
                    ...(running !== undefined ? { simulatorRunning: running } : {}),
                  }
                : prev
            );
            setLastBallAt(Date.now());
            return;
          }

          if (type === 'match_reset') {
            setBalls([]);
            setSummaries([]);
            void hydrateMatch();
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setWsState(navigator.onLine ? 'reconnecting' : 'offline');
        reconnectTimerRef.current = window.setTimeout(() => connectWs(true), 1800);
      };

      ws.onerror = () => ws.close();
    };

    void hydrateMatch().then(() => {
      if (!disposed) connectWs(false);
    });

    const pingInterval = window.setInterval(() => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'ping' }));
      }
    }, 20000);

    return () => {
      disposed = true;
      window.clearInterval(pingInterval);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) wsRef.current.close();
    };
  }, [showRibbon]);

  const handleAuthSuccess = (newToken: string, newUser: User) => {
    setToken(newToken);
    setUser(newUser);
    localStorage.setItem(TOKEN_KEY, newToken);
    localStorage.setItem(USER_KEY, JSON.stringify(newUser));
    void refreshAuxData(newToken);
  };

  const handleLogout = () => {
    setToken(null);
    setUser(null);
    setPredictions([]);
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  };

  const toggleAlerts = async () => {
    if (alertsEnabled) {
      setAlertsEnabled(false);
      return;
    }
    await requestNotificationPermission();
    setAlertsEnabled(true);
    playWicketChime();
  };

  const sc = match?.scorecard;
  const inn1Sc = match?.inningsScorecards?.[0];
  const battingShort =
    match && sc ? (sc.battingTeam === match.teamA ? match.teamAShort : match.teamBShort) : 'IND';
  const bowlingShort =
    match && sc ? (sc.battingTeam === match.teamA ? match.teamBShort : match.teamAShort) : 'AUS';

  const activeBatters =
    sc?.batting.filter((b) => !b.out && (b.name === sc.striker || b.name === sc.nonStriker)) || [];
  const activeBowler = sc?.bowling.find((b) => b.name === sc.bowler);

  const partnership = useMemo(
    () =>
      match && sc
        ? computeCurrentPartnership(balls, match.currentCycle, sc.innings, sc.striker, sc.nonStriker)
        : null,
    [balls, match, sc]
  );

  // RRR pressure color indicator
  const rrrColor = (() => {
    if (!sc || sc.requiredRunRate === null) return 'text-black';
    const gap = sc.requiredRunRate - sc.runRate;
    if (gap <= 0) return 'text-[#248a3d]';
    if (gap <= 2.2) return 'text-[#c93400]';
    return 'text-[#ff3b30]';
  })();

  const scoreAnimClass =
    scoreFlash === 'wicket'
      ? 'anim-score-wicket'
      : scoreFlash === 'six'
        ? 'anim-score-six'
        : 'anim-score-runs';

  const statusLine = !sc
    ? ''
    : sc.target !== null && sc.runsNeeded !== null
      ? sc.runsNeeded === 0
        ? `${sc.battingTeam} reached the target of ${sc.target}`
        : `${sc.battingTeam} need ${sc.runsNeeded} run${sc.runsNeeded === 1 ? '' : 's'} from ${sc.ballsRemaining} ball${sc.ballsRemaining === 1 ? '' : 's'}`
      : match?.status === 'INNINGS_BREAK'
        ? `Innings break · ${sc.battingTeam} posted ${sc.runs}/${sc.wickets}`
        : `${sc.battingTeam} batting · Innings ${sc.innings}`;

  const ribbonStyle =
    ribbon?.kind === 'wicket'
      ? 'bg-[#ff3b30]/12 text-[#d70015]'
      : ribbon?.kind === 'six'
        ? 'bg-[#af52de]/12 text-[#8944ab]'
        : 'bg-[#007aff]/12 text-[#0040dd]';

  const simIntervalMs = match?.simulatorIntervalMs || 2500;
  const elapsedMs = Math.max(0, nowMs - lastBallAt);
  const secsUntilNext = Math.max(0, Math.ceil((simIntervalMs - elapsedMs) / 1000));
  const progressPct = Math.min(100, Math.round((elapsedMs / simIntervalMs) * 100));
  const showCountdown = !!match?.simulatorRunning && wsState === 'live' && simIntervalMs >= 5000;

  const desktopTabs: { id: Tab; label: string }[] = [
    { id: 'live', label: 'Commentary' },
    { id: 'scorecard', label: 'Scorecard' },
    { id: 'graphs', label: 'Overs' },
    { id: 'predict', label: 'Predictions' },
  ];

  const mobileTabs: { id: Tab; label: string; icon: typeof Activity }[] = [
    { id: 'live', label: 'Live', icon: Activity },
    { id: 'scorecard', label: 'Card', icon: ClipboardList },
    { id: 'graphs', label: 'Overs', icon: BarChart3 },
    { id: 'predict', label: 'Predict', icon: Target },
    { id: 'chat', label: 'Chat', icon: MessageSquare },
    { id: 'ask', label: 'Ask', icon: Sparkles },
  ];

  return (
    <div className="min-h-screen bg-[#f2f2f7] pb-24 text-black lg:pb-12">
      {/* Apple Vibrancy Top Bar */}
      <header className="apple-glass sticky top-0 z-30 border-b border-black/[0.08]">
        <div className="mx-auto flex h-14 max-w-[1120px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="h-2.5 w-2.5 rounded-full bg-[#34c759]" aria-hidden="true" />
            <span className="text-[16px] font-semibold tracking-[-0.02em] text-black">
              Krikbuzz <span className="font-normal text-[#8e8e93]">Live</span>
            </span>
            <span className="hidden h-3.5 w-px bg-[#c6c6c8] sm:inline-block" />
            <span
              className="hidden items-center gap-1.5 text-[12px] font-medium text-[#6e6e73] sm:inline-flex"
              title={`Sequence #${lastSeq}`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  wsState === 'live'
                    ? 'anim-live-dot bg-[#34c759]'
                    : wsState === 'offline'
                      ? 'bg-[#ff3b30]'
                      : 'bg-[#ff9500]'
                }`}
              />
              {wsState === 'live'
                ? 'Live'
                : wsState === 'replaying'
                  ? 'Catching up'
                  : wsState === 'offline'
                    ? 'Offline'
                    : 'Connecting'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={toggleAlerts}
              aria-pressed={alertsEnabled}
              aria-label={alertsEnabled ? 'Disable wicket alerts' : 'Enable wicket alerts'}
              title={alertsEnabled ? 'Wicket alerts on' : 'Enable wicket alerts'}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                alertsEnabled
                  ? 'bg-[#007aff]/12 text-[#007aff]'
                  : 'text-[#6e6e73] hover:bg-black/[0.06] hover:text-black'
              }`}
            >
              {alertsEnabled ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
            </button>

            {user?.role === 'admin' && match && (
              <button
                onClick={() => setAdminOpen(true)}
                className="rounded-full bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#007aff] shadow-[0_1px_2px_rgba(0,0,0,0.06)] transition hover:bg-[#f9f9fb]"
              >
                Controls
              </button>
            )}

            {user ? (
              <div className="flex items-center gap-2 pl-1">
                <span className="hidden max-w-[120px] truncate text-[12.5px] font-medium text-black sm:inline">
                  {user.name}
                </span>
                <button
                  onClick={handleLogout}
                  aria-label="Log out"
                  title="Log out"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#6e6e73] transition hover:bg-black/[0.06] hover:text-[#ff3b30]"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setAuthOpen(true)}
                className="rounded-full bg-[#007aff] px-3.5 py-1.5 text-[12.5px] font-medium text-white transition hover:bg-[#0066d6]"
              >
                Sign in
              </button>
            )}
          </div>
        </div>

        {/* Sticky Compact Mini-Scorebar when scrolling past hero */}
        {showMiniBar && match && sc && (
          <div className="apple-glass-sheet anim-mini-bar border-t border-black/[0.08] px-4 py-2">
            <div className="mx-auto flex max-w-[1120px] items-center justify-between gap-3 text-[12.5px] tabular-nums sm:px-2">
              <div className="flex items-center gap-2.5">
                <TeamCrest code={battingShort} size="sm" />
                <span className="font-semibold text-black">{battingShort}</span>
                <span className="font-bold text-[#007aff]">
                  {sc.runs}/{sc.wickets}
                </span>
                <span className="text-[#8e8e93]">({sc.overs})</span>
                <span className="hidden text-[#8e8e93] sm:inline">
                  RR {sc.runRate.toFixed(2)}
                </span>
              </div>
              <div className="flex items-center gap-1">
                {sc.thisOver.slice(-6).map((item) => (
                  <span
                    key={item.seq}
                    className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] ${badgeClass(
                      item.badge
                    )}`}
                  >
                    {item.badge}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-[1120px] space-y-5 px-4 pt-5 sm:px-6">
        {isOffline && (
          <div className="rounded-2xl bg-[#fdf5e7] px-4 py-2.5 text-[12.5px] text-[#8a510c] ring-1 ring-[#efd7ab]">
            Offline mode — showing saved scorecard{cachedAt ? ` from ${new Date(cachedAt).toLocaleTimeString()}` : ''}.
          </div>
        )}

        {/* Minimal Scoreboard Hero Card */}
        <section
          ref={heroRef}
          aria-label="Live scoreboard"
          aria-live="polite"
          className="kb-card overflow-hidden"
        >
          {match && sc ? (
            <>
              <div className="p-5 sm:p-6">
                {/* Match meta + inline event ribbon */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[12.5px] text-[#6e6e73]">
                    <span className="font-medium text-[#1c1c1e]">{match.title}</span>
                    <span className="mx-2 text-[#d1d1d6]">·</span>
                    <span>{match.venue}</span>
                  </div>

                  {ribbon ? (
                    <span
                      key={ribbon.label}
                      className={`anim-ribbon rounded-full px-3 py-0.5 text-[11.5px] font-semibold ${ribbonStyle}`}
                    >
                      {ribbon.label}
                    </span>
                  ) : (
                    <span className="text-[12px] text-[#8e8e93] tabular-nums">
                      {showCountdown
                        ? secsUntilNext > 0
                          ? `Next ball in ${secsUntilNext}s`
                          : 'Bowling...'
                        : `${match.oversPerInnings} overs · #${lastSeq}`}
                    </span>
                  )}
                </div>

                {/* Score Row */}
                <div className="mt-5 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
                  <div className="flex items-center gap-3.5">
                    <TeamCrest code={battingShort} size="md" />
                    <div>
                      <div className="text-[12px] font-medium text-[#8e8e93]">{sc.battingTeam}</div>
                      <div className="flex items-baseline gap-2 tabular-nums">
                        <span
                          key={`${sc.runs}-${sc.wickets}`}
                          className={`${scoreAnimClass} text-[42px] font-bold leading-none tracking-[-0.04em] text-black sm:text-[48px]`}
                        >
                          {sc.runs}/{sc.wickets}
                        </span>
                        <span className="text-[16px] font-normal text-[#8e8e93]">
                          {sc.overs} ov
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Clean horizontal quick-stats strip */}
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2 tabular-nums">
                    {sc.innings === 2 && inn1Sc && (
                      <div className="flex items-center gap-2">
                        <TeamCrest code={bowlingShort} size="sm" />
                        <div>
                          <div className="text-[10.5px] font-medium text-[#8e8e93]">
                            {bowlingShort}
                          </div>
                          <div className="text-[14px] font-semibold text-[#6e6e73]">
                            {inn1Sc.runs}/{inn1Sc.wickets}{' '}
                            <span className="font-normal text-[#8e8e93]">({inn1Sc.overs})</span>
                          </div>
                        </div>
                      </div>
                    )}
                    <div>
                      <div className="text-[10.5px] font-medium uppercase tracking-wider text-[#8e8e93]">
                        CRR
                      </div>
                      <div className="text-[15px] font-semibold text-[#1c1c1e]">
                        {sc.runRate.toFixed(2)}
                      </div>
                    </div>
                    {sc.target !== null && (
                      <>
                        <div>
                          <div className="text-[10.5px] font-medium uppercase tracking-wider text-[#8e8e93]">
                            Target
                          </div>
                          <div className="text-[15px] font-semibold text-[#1c1c1e]">
                            {sc.target}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10.5px] font-medium uppercase tracking-wider text-[#8e8e93]">
                            RRR
                          </div>
                          <div className={`text-[15px] font-semibold ${rrrColor}`}>
                            {(sc.requiredRunRate ?? 0).toFixed(2)}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <p className={`mt-3 text-[13px] font-medium tabular-nums ${sc.target !== null ? rrrColor : 'text-[#248a3d]'}`}>
                  {statusLine}
                </p>

                {/* Active Crease + Inline SR + Current Over Balls */}
                <div className="mt-5 flex flex-col justify-between gap-4 border-t border-black/[0.05] pt-4 md:flex-row md:items-center">
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] tabular-nums">
                    {activeBatters.map((b) => (
                      <div key={b.name} className="flex items-baseline gap-1.5">
                        <span className="font-medium text-black">
                          {b.name}
                          {sc.striker === b.name && (
                            <span className="ml-0.5 text-[#007aff]" aria-label="on strike">
                              *
                            </span>
                          )}
                        </span>
                        <span className="font-semibold text-[#1c1c1e]">{b.runs}</span>
                        <span className="text-[12px] text-[#8e8e93]">({b.balls})</span>
                        <span className="hidden text-[11px] text-[#aeaeb2] sm:inline">
                          SR {b.strikeRate.toFixed(0)}
                        </span>
                      </div>
                    ))}
                    {activeBowler && (
                      <div className="flex items-baseline gap-1.5 text-[12.5px] text-[#6e6e73]">
                        <span>{activeBowler.name}</span>
                        <span className="font-semibold text-[#1c1c1e]">
                          {activeBowler.wickets}/{activeBowler.runs}
                        </span>
                        <span className="text-[#8e8e93]">({activeBowler.overs})</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    <span className="mr-1 shrink-0 text-[12px] text-[#8e8e93] tabular-nums">
                      Ov {sc.currentOver}
                    </span>
                    {sc.thisOver.length === 0 ? (
                      <span className="text-[12px] text-[#8e8e93]">Starting</span>
                    ) : (
                      sc.thisOver.map((item) => (
                        <span
                          key={item.seq}
                          title={`Ball ${item.overLabel}`}
                          className={`anim-chip-in inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full px-1.5 text-[11.5px] tabular-nums ${badgeClass(
                            item.badge
                          )}`}
                        >
                          {item.badge}
                        </span>
                      ))
                    )}
                  </div>
                </div>

                {/* Live Partnership Split-Bar */}
                {partnership && partnership.runs > 0 && (
                  <div className="mt-4 pt-3 border-t border-black/[0.04]">
                    <div className="mb-1.5 flex items-center justify-between text-[11.5px] tabular-nums text-[#6e6e73]">
                      <span>
                        <span className="font-medium text-[#1c1c1e]">{partnership.batterA}</span>{' '}
                        {partnership.runsA}
                      </span>
                      <span className="font-medium text-[#1c1c1e]">
                        Partnership {partnership.runs} ({partnership.balls})
                      </span>
                      <span>
                        {partnership.runsB}{' '}
                        <span className="font-medium text-[#1c1c1e]">{partnership.batterB}</span>
                      </span>
                    </div>
                    <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[#e5e5ea]">
                      <div
                        className="h-full bg-[#007aff] transition-all duration-500 ease-out"
                        style={{
                          width: `${Math.round((partnership.runsA / partnership.runs) * 100)}%`,
                        }}
                      />
                      <div
                        className="h-full bg-[#34c759] transition-all duration-500 ease-out"
                        style={{
                          width: `${Math.round((partnership.runsB / partnership.runs) * 100)}%`,
                        }}
                      />
                      {partnership.extras > 0 && (
                        <div
                          className="h-full bg-[#c6c6c8] transition-all duration-500 ease-out"
                          style={{
                            width: `${Math.round((partnership.extras / partnership.runs) * 100)}%`,
                          }}
                        />
                      )}
                    </div>
                  </div>
                )}
              </div>

              {showCountdown && (
                <div className="h-[2.5px] w-full bg-[#f2f2f7]" aria-hidden="true">
                  <div
                    className="h-full bg-[#007aff]/60 transition-[width] duration-500 ease-linear"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              )}
            </>
          ) : (
            <div className="p-6">
              <div className="h-4 w-48 animate-pulse rounded bg-[#f2f2f5]" />
              <div className="mt-5 h-10 w-40 animate-pulse rounded bg-[#f2f2f5]" />
              <div className="mt-6 h-4 w-full animate-pulse rounded bg-[#f2f2f5]" />
            </div>
          )}
        </section>

        {/* Main Content Grid */}
        <div className="grid gap-5 lg:grid-cols-12 lg:items-start">
          <div className="space-y-4 lg:col-span-8">
            {/* Apple Segmented Desktop Tabs */}
            <div
              className="hidden rounded-xl bg-[rgba(118,118,128,0.12)] p-1 lg:grid lg:grid-cols-4"
              role="tablist"
              aria-label="Match sections"
            >
              {desktopTabs.map((t) => {
                const selected =
                  activeTab === t.id ||
                  (t.id === 'live' && (activeTab === 'chat' || activeTab === 'ask'));
                return (
                  <button
                    key={t.id}
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveTab(t.id)}
                    className={`rounded-[9px] py-1.5 text-[13px] transition-all duration-200 ${
                      selected
                        ? 'bg-white font-semibold text-black shadow-[0_1px_3px_rgba(0,0,0,0.1),0_0_0_0.5px_rgba(0,0,0,0.04)]'
                        : 'font-medium text-[#6e6e73] hover:text-black'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div key={activeTab} className="anim-panel" role="tabpanel">
              {(activeTab === 'live' ||
                (activeTab === 'chat' && typeof window !== 'undefined' && window.innerWidth >= 1024) ||
                (activeTab === 'ask' && typeof window !== 'undefined' && window.innerWidth >= 1024)) && (
                <div className={activeTab === 'chat' || activeTab === 'ask' ? 'hidden lg:block' : ''}>
                  <LiveFeedPanel
                    balls={balls}
                    summaries={summaries}
                    loading={loading}
                    error={error}
                    onRetry={hydrateMatch}
                  />
                </div>
              )}

              {activeTab === 'scorecard' && match && (
                <ScorecardPanel match={match} isOffline={isOffline} cachedAt={cachedAt} />
              )}

              {activeTab === 'graphs' && match && (
                <OversGraphPanel match={match} balls={balls} />
              )}

              {activeTab === 'predict' && match && (
                <PredictionsPanel
                  match={match}
                  user={user}
                  token={token}
                  predictions={predictions}
                  leaderboard={leaderboard}
                  onRequireAuth={() => setAuthOpen(true)}
                  onRefresh={() => refreshAuxData()}
                />
              )}

              {activeTab === 'chat' && (
                <div className="lg:hidden">
                  <ChatPanel
                    matchId={MATCH_ID}
                    messages={chatMessages}
                    user={user}
                    token={token}
                    onRequireAuth={() => setAuthOpen(true)}
                    onMessageAccepted={(msg) =>
                      setChatMessages((prev) =>
                        prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
                      )
                    }
                  />
                </div>
              )}

              {activeTab === 'ask' && (
                <div className="lg:hidden">
                  <AskMatchPanel matchId={MATCH_ID} />
                </div>
              )}
            </div>
          </div>

          {/* Desktop Pinned Companion Column */}
          <aside className="hidden space-y-3 lg:sticky lg:top-20 lg:col-span-4 lg:block">
            <div className="grid grid-cols-2 rounded-xl bg-[rgba(118,118,128,0.12)] p-1" role="tablist">
              {(
                [
                  { id: 'chat', label: 'Chat' },
                  { id: 'ask', label: 'Ask' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  role="tab"
                  aria-selected={sideTab === item.id}
                  onClick={() => setSideTab(item.id)}
                  className={`rounded-[9px] py-1.5 text-[13px] transition-all duration-200 ${
                    sideTab === item.id
                      ? 'bg-white font-semibold text-black shadow-[0_1px_3px_rgba(0,0,0,0.1),0_0_0_0.5px_rgba(0,0,0,0.04)]'
                      : 'font-medium text-[#6e6e73] hover:text-black'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div key={sideTab} className="anim-panel">
              {sideTab === 'chat' ? (
                <ChatPanel
                  matchId={MATCH_ID}
                  messages={chatMessages}
                  user={user}
                  token={token}
                  onRequireAuth={() => setAuthOpen(true)}
                  onMessageAccepted={(msg) =>
                    setChatMessages((prev) =>
                      prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
                    )
                  }
                />
              ) : (
                <AskMatchPanel matchId={MATCH_ID} />
              )}
            </div>
          </aside>
        </div>
      </main>

      {/* Floating iOS Glass Bottom Tab Bar (Mobile) */}
      <nav
        aria-label="Mobile navigation"
        className="apple-glass-sheet fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-30 mx-auto max-w-md rounded-full border border-black/[0.06] px-2 py-1.5 shadow-[0_10px_34px_rgba(0,0,0,0.12)] lg:hidden"
      >
        <div className="grid grid-cols-6 gap-0.5" role="tablist">
          {mobileTabs.map(({ id, label, icon: Icon }) => {
            const selected = activeTab === id;
            return (
              <button
                key={id}
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(id)}
                className={`flex flex-col items-center gap-0.5 rounded-full py-1.5 text-[10px] font-medium transition-colors ${
                  selected ? 'bg-[#007aff]/12 text-[#007aff]' : 'text-[#8e8e93] hover:text-black'
                }`}
              >
                <Icon className="h-[18px] w-[18px]" strokeWidth={selected ? 2.2 : 1.8} />
                {label}
              </button>
            );
          })}
        </div>
      </nav>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthSuccess={handleAuthSuccess}
      />
      {user?.role === 'admin' && token && match && (
        <AdminModal
          open={adminOpen}
          match={match}
          token={token}
          onClose={() => setAdminOpen(false)}
          onRefresh={() => void hydrateMatch()}
        />
      )}
    </div>
  );
}
