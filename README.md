# Krikbuzz Live

A real-time, mobile-first cricket match centre powered by **Spring Boot 3.4 (Java 21)**, **Python FastAPI AI service**, **React 19 + TypeScript + Tailwind CSS v4 (PWA)**, **native WebSockets**, **PostgreSQL**, and **Redis Pub/Sub** horizontal scaling.

## Live Deployment

- **Frontend (Vercel):** https://krikbuzz-live-six-beta.vercel.app
- **Backend API & WebSocket (Railway):** https://backend-production-6933d70b.up.railway.app
- **Health Check:** https://backend-production-6933d70b.up.railway.app/api/health
- **AI Service:** Internal Railway private service (`ai-service:8001`, called directly by Spring Boot)

> The always-live `demo` match simulator runs at `SIMULATOR_INTERVAL_MS=2500` (strictly ≥ 1 ball every 3s). The hosted backend runs H2 (PostgreSQL compatibility mode) with zero-key deterministic AI fallbacks by default; PostgreSQL, Redis Pub/Sub (G1), and LLM keys (`GEMINI_API_KEY` / `GROQ_API_KEY` / `OPENROUTER_API_KEY` / `OPENAI_API_KEY`) are all supported via environment variables.

## Features Status

| ID | Requirement | Status | Notes |
|----|-------------|--------|-------|
| M1 | Auth & roles (`fan` / `admin`) | Done | JWT Bearer + BCrypt, server-enforced RBAC, signup always assigns `fan` |
| M2 | Live feed & ball-accurate scorecard | Done | Sequenced deliveries (`seq`), legal-ball overs, CRR/RRR, extras, batting & bowling tables |
| M3 | Realtime WebSocket fan-out (< 1s) & replay | Done | Native `/ws?matchId=<id>&since=<seq>` with buffer-then-flush ordered replay |
| M4 | Predictions & live leaderboard | Done | Pre-over locking, unique fan/over DB constraint, exact (+10) / adjacent (+3) / miss (0) |
| M5 | Fan chat, rate limit & AI moderation | Done | Realtime broadcast, 5 msgs / 10s sliding window (`HTTP 429`), abuse blocked (`HTTP 422`) |
| M6 | AI commentary & grounded Q&A | Done | Async non-blocking ball commentary + strict numeric verifier & out-of-scope refusals |
| M7 | Mobile-first responsive UI & accessibility | Done | ARIA tabs & live regions, keyboard navigation, loading/empty/error states, tabular numerals |
| G1 | Scale WS hub across 2 instances (Redis Pub/Sub) | Done | `docker-compose.yml` runs `backend-1` + `backend-2` behind Nginx + Redis Pub/Sub |
| G2 | AI innings summary (3 highlights) | Done | Generated asynchronously on innings end, persisted & broadcast live |
| Bonus | Push notifications for wickets | Done | Web Notification API + Web Audio chime + assertive in-app alert banner |
| Bonus | Offline PWA scorecard | Done | `manifest.webmanifest`, service worker (`sw.js`), `localStorage` snapshot cache |
| Bonus | Voice "Ask the match" | Done | Web Speech API mic button with graceful unsupported-browser notice |

## Test Logins

Seeded automatically on startup (configurable via `.env`):

| Role | Email | Password |
|------|-------|----------|
| **Admin** | `admin@krikbuzz.live` | `Admin@123` |
| **Fan** | `fan@krikbuzz.live` | `Fan@123` |

## Required API Contract

- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup` `{ email, password, name }` → `201 { token, user }`
- `POST /api/auth/login` `{ email, password }` → `200 { token, user }`
- `GET /api/matches` → `{ matches: [...] }`
- `GET /api/matches/:id/balls?since=<seq>` → `{ balls: [...] }`
- `WS /ws?matchId=<id>&since=<seq>` → JSON frames with `"type": "ball"` and increasing `"seq"`
- `POST /api/matches/:id/predictions` `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`)
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat` `{ text }` (`429` rate limit, `422` AI moderation)
- `POST /api/matches/:id/ask` `{ question }` → `{ answer, grounded, refused, sources }`
- `POST /api/matches/:id/simulate` (Admin only: `401` unauthenticated, `403` fan)

## Quick Start (Local Development — Zero External DB Required)

Copy `.env.example` to `.env` if you want to add an optional LLM key (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, or `OPENAI_API_KEY`). Without a key, all AI features run with the built-in grounded deterministic engines so everything works immediately offline.

### 1. Start the Python AI Service (port 8001)
```bash
cd ai-service
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8001
```

### 2. Start the Spring Boot Backend (port 8080)
```bash
cd backend
mvn spring-boot:run
```
Uses H2 in PostgreSQL compatibility mode by default when `SPRING_DATASOURCE_URL` is unset. Starts the always-live `demo` match simulator automatically (1 ball every **2.5 seconds** by default, strictly meeting the ≥ 1 ball / 3s evaluation contract even with jitter, looping forever with monotonic `seq`; admins can also switch to randomized real-time pacing `~8s` / `~20s` / `~30s` live in the **Controls** panel).

### 3. Start the React Frontend (port 5173)
```bash
cd frontend
npm install
npm run dev
```
Open http://localhost:5173. Vite proxies `/api` and `/ws` straight to `http://localhost:8080`.

## Full Scaled Stack (Docker Compose: 2 Backend Instances + Redis + PostgreSQL + Nginx)

```bash
cp .env.example .env
docker compose up --build
```
Open http://localhost:8080. Nginx load-balances `/api` and `/ws` across `backend-1` (simulator leader) and `backend-2` (follower synced via Redis Pub/Sub).

## Running Tests & 50-Client Realtime Load Benchmark

```bash
# Python AI guardrail & moderation tests
cd ai-service && python3 -m pytest -v

# Spring Boot unit & contract integration tests
cd backend && mvn test -B

# Live end-to-end contract + 50 concurrent WS fan-out + reconnect replay test
node scripts/verify_live.mjs http://localhost:8080
```

## AI Usage Log

- **Ball commentary (`ai-service/app/commentary.py`)**: Uses configured LLM provider (Gemini/Groq/OpenRouter/OpenAI) with a strict one-line ball-facts prompt and numeric grounding guard; falls back to varied deterministic cricket templates so the live feed is never blocked.
- **Ask the match (`ai-service/app/grounded_qa.py`)**: Combines an out-of-scope refusal screen, exact match-context injection from the database, and a post-generation numeric verifier that rejects any hallucinated number not present in stored match data.
- **Chat moderation (`ai-service/app/moderation.py`)**: Fast deterministic normalization + leetspeak/obfuscation pattern screen backed by optional LLM nuance review. Abusive messages return `HTTP 422`.
- **Innings summary (`ai-service/app/summary.py`)**: Generates title + exactly 3 grounded highlights when an innings concludes, verified by the same numeric allow-list checker.
