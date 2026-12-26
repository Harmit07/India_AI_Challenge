import type {
  AskResponse,
  BallEvent,
  ChatMessage,
  LeaderboardEntry,
  MatchView,
  Prediction,
  PredictionBucket,
  User,
} from './types';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function buildWsUrl(matchId: string, since?: number | null): string {
  const configured = import.meta.env.VITE_WS_URL;
  let base: string;
  if (configured) {
    base = configured.replace(/\/$/, '');
  } else {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    base = `${proto}//${window.location.host}`;
  }
  const params = new URLSearchParams({ matchId });
  if (typeof since === 'number' && since >= 0) {
    params.set('since', String(since));
  }
  return `${base}/ws?${params.toString()}`;
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;

  constructor(status: number, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });
  let body: Record<string, unknown> = {};
  try {
    body = await res.json();
  } catch {
    body = {};
  }
  if (!res.ok) {
    const retryAfter = res.headers.get('Retry-After');
    if (retryAfter) {
      body.retryAfterHeader = retryAfter;
    }
    throw new ApiError(
      res.status,
      String(body.error || body.reason || `Request failed (${res.status})`),
      body
    );
  }
  return body as T;
}

export const api = {
  signup: (email: string, password: string, name: string) =>
    request<{ token: string; user: User }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, name }),
    }),

  login: (email: string, password: string) =>
    request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  me: (token: string) => request<{ user: User }>('/api/auth/me', {}, token),

  getMatches: () => request<{ matches: MatchView[] }>('/api/matches'),

  getMatch: (id: string) => request<MatchView>(`/api/matches/${encodeURIComponent(id)}`),

  getBallsSince: (id: string, since: number) =>
    request<{ balls: BallEvent[] }>(`/api/matches/${encodeURIComponent(id)}/balls?since=${since}`),

  getLeaderboard: (id: string) =>
    request<{ matchId: string; leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(id)}/leaderboard`
    ),

  getMyPredictions: (id: string, token: string) =>
    request<{ predictions: Prediction[] }>(
      `/api/matches/${encodeURIComponent(id)}/predictions/me`,
      {},
      token
    ),

  submitPrediction: (
    id: string,
    innings: number,
    over: number,
    bucket: PredictionBucket,
    token: string
  ) =>
    request<{ prediction: Prediction }>(
      `/api/matches/${encodeURIComponent(id)}/predictions`,
      {
        method: 'POST',
        body: JSON.stringify({ innings, over, bucket }),
      },
      token
    ),

  getChat: (id: string) =>
    request<{ messages: ChatMessage[] }>(`/api/matches/${encodeURIComponent(id)}/chat?limit=60`),

  sendChat: (id: string, text: string, token: string) =>
    request<{ message: ChatMessage; remainingInWindow: number }>(
      `/api/matches/${encodeURIComponent(id)}/chat`,
      {
        method: 'POST',
        body: JSON.stringify({ text }),
      },
      token
    ),

  askMatch: (id: string, question: string) =>
    request<AskResponse>(`/api/matches/${encodeURIComponent(id)}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),

  simulate: (
    id: string,
    action: 'step' | 'start' | 'stop' | 'reset' | 'speed',
    token: string,
    count = 1,
    intervalMs?: number
  ) =>
    request<Record<string, unknown>>(
      `/api/matches/${encodeURIComponent(id)}/simulate`,
      {
        method: 'POST',
        body: JSON.stringify({ action, count, ...(intervalMs ? { intervalMs } : {}) }),
      },
      token
    ),
};
