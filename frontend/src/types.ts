export interface User {
  id: number;
  email: string;
  name: string;
  role: 'fan' | 'admin' | string;
}

export interface BatterRow {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  out: boolean;
  dismissal: string;
}

export interface BowlerRow {
  name: string;
  legalBalls: number;
  overs: string;
  runs: number;
  wickets: number;
  economy: number;
}

export interface FallOfWicket {
  wicketNumber: number;
  score: number;
  batter: string;
  overLabel: string;
  type: string;
}

export interface OverBallChip {
  seq: number;
  overLabel: string;
  badge: string;
  totalRuns: number;
  isWicket: boolean;
  isLegal: boolean;
}

export interface Scorecard {
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  oversDecimal: number;
  runRate: number;
  target: number | null;
  requiredRunRate: number | null;
  runsNeeded: number | null;
  ballsRemaining: number;
  extras: number;
  extrasBreakdown: {
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  striker: string | null;
  nonStriker: string | null;
  bowler: string | null;
  currentOver: number;
  thisOverRuns: number;
  thisOver: OverBallChip[];
  batting: BatterRow[];
  bowling: BowlerRow[];
  fallOfWickets: FallOfWicket[];
}

export interface InningsSummary {
  innings: number;
  title: string;
  highlights: string[];
  source: string;
}

export interface BallEvent {
  type: 'ball';
  matchId: string;
  seq: number;
  cycle: number;
  innings: number;
  over: number;
  ballInOver: number;
  overLabel: string;
  battingTeam: string;
  bowlingTeam: string;
  batter: string;
  nonStriker: string;
  bowler: string;
  runsOffBat: number;
  extras: number;
  extraType: string;
  totalRuns: number;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: string | null;
  dismissedBatter: string | null;
  badge: string;
  commentary: string;
  commentarySource: string;
  timestamp: string;
  replayed?: boolean;
  scorecard: {
    innings: number;
    runs: number;
    wickets: number;
    legalBalls: number;
    overs: string;
    runRate: number;
  };
}

export interface MatchView {
  id: string;
  title: string;
  teamA: string;
  teamAShort: string;
  teamB: string;
  teamBShort: string;
  venue: string;
  format: string;
  oversPerInnings: number;
  status: 'LIVE' | 'INNINGS_BREAK' | 'COMPLETED' | string;
  currentInnings: number;
  currentCycle: number;
  currentSeq: number;
  simulatorRunning: boolean;
  simulatorIntervalMs?: number;
  simulatorBaseIntervalMs?: number;
  connectedClients?: number;
  scorecard: Scorecard;
  inningsScorecards: Scorecard[];
  nextOpenOver: number;
  inningsSummaries?: InningsSummary[];
  recentBalls?: BallEvent[];
}

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface Prediction {
  id: number;
  matchId: string;
  cycle: number;
  userId: number;
  userName: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  status: 'PENDING' | 'SCORED';
  actualRuns: number | null;
  actualBucket: string | null;
  points: number;
  outcome: 'EXACT' | 'ADJACENT' | 'MISS' | null;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: number;
  name: string;
  points: number;
  exactHits: number;
  adjacentHits: number;
  totalPredictions: number;
  scoredPredictions: number;
  accuracy: number;
}

export interface ChatMessage {
  id: number;
  matchId: string;
  userId: number;
  userName: string;
  userRole: string;
  text: string;
  createdAt: string;
}

export interface AskResponse {
  answer: string;
  grounded: boolean;
  refused: boolean;
  sources?: string[];
  source?: string;
}
