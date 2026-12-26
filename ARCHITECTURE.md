# Krikbuzz Live — Architecture

## System Overview

```mermaid
flowchart LR
    subgraph Clients["Clients (Mobile-First PWA)"]
        Web["React 19 + TS + Tailwind PWA"]
        SW["Service Worker + Offline Cache"]
        WS50["50+ Concurrent WS Clients"]
    end

    Nginx["Nginx Load Balancer\n(/api, /ws upgrade, static)"]

    subgraph Backend["Spring Boot 3.4 Cluster (Java 21)"]
        B1["backend-1\nSimulator Leader + API + WS Hub"]
        B2["backend-2\nAPI + WS Hub (Follower)"]
    end

    Redis[("Redis 7\nPub/Sub + Sliding-Window Rate Limit")]
    PG[("PostgreSQL 16\n(H2 PG-mode local fallback)")]

    subgraph AI["Python 3.12 FastAPI AI Service"]
        Mod["Moderation\n(/moderate)"]
        Comm["Commentary\n(/commentary)"]
        QA["Grounded Q&A + Numeric Verifier\n(/ask)"]
        Sum["Innings Summary\n(/summary)"]
    end

    LLM["Optional LLM Provider\n(Gemini / Groq / OpenRouter / OpenAI)"]

    Web --> Nginx
    WS50 --> Nginx
    Web -.-> SW
    Nginx --> B1
    Nginx --> B2
    B1 <--> Redis
    B2 <--> Redis
    B1 --> PG
    B2 --> PG
    B1 --> AI
    B2 --> AI
    AI -.-> LLM
```

## Data Model

```mermaid
erDiagram
    USERS {
        bigint id PK
        varchar email UK
        varchar password_hash
        varchar name
        varchar role "fan | admin"
        timestamp created_at
    }
    MATCHES {
        varchar id PK
        varchar title
        varchar team_a
        varchar team_b
        int overs_per_innings
        varchar status "LIVE | INNINGS_BREAK | COMPLETED"
        int current_innings
        int current_cycle
        bigint current_seq
        boolean simulator_running
    }
    BALLS {
        bigint id PK
        varchar match_id FK
        bigint seq "UK (match_id, seq)"
        int cycle
        int innings
        int over_number
        int ball_in_over
        varchar extra_type "NONE|WIDE|NO_BALL|BYE|LEG_BYE"
        int runs_off_bat
        int extras
        int total_runs
        boolean legal
        boolean wicket
        varchar commentary
    }
    PREDICTIONS {
        bigint id PK
        varchar match_id FK
        int cycle
        bigint user_id FK
        int innings
        int over_number "UK (match,cycle,user,innings,over)"
        varchar bucket "0-5 | 6-10 | 11+"
        varchar status "PENDING | SCORED"
        int points "10 | 3 | 0"
    }
    CHAT_MESSAGES {
        bigint id PK
        varchar match_id FK
        bigint user_id FK
        varchar user_name
        varchar text
        timestamp created_at
    }
    INNINGS_SUMMARIES {
        bigint id PK
        varchar match_id FK
        int cycle
        int innings "UK (match,cycle,innings)"
        varchar title
        varchar highlights_json
    }

    MATCHES ||--o{ BALLS : has
    MATCHES ||--o{ PREDICTIONS : tracks
    USERS ||--o{ PREDICTIONS : submits
    MATCHES ||--o{ CHAT_MESSAGES : hosts
    USERS ||--o{ CHAT_MESSAGES : sends
    MATCHES ||--o{ INNINGS_SUMMARIES : wraps
```

## How a Reconnecting Fan Gets Every Missed Ball (Zero Gaps, Zero Duplicates)

```mermaid
sequenceDiagram
    participant Client as Fan WebSocket Client
    participant Hub as MatchWebSocketHandler
    participant DB as PostgreSQL / H2
    participant Sim as Ball Simulator / Redis

    Note over Client: Network dropped after seq = 12
    Client->>Hub: Connect /ws?matchId=demo&since=12
    Hub->>Hub: Register SessionState (replaying=true, pending=[])
    Sim-->>Hub: Live ball seq=15 arrives mid-replay
    Hub->>Hub: Buffer seq=15 in session.pending
    Hub->>DB: SELECT * FROM balls WHERE match_id='demo' AND seq > 12 ORDER BY seq ASC
    DB-->>Hub: [seq=13, seq=14]
    Hub-->>Client: ball seq=13 (replayed=true)
    Hub-->>Client: ball seq=14 (replayed=true)
    Hub->>Hub: Drain pending sorted by seq, skip seq <= lastSentSeq
    Hub-->>Client: ball seq=15 (live!)
    Hub->>Hub: Set replaying=false, send replay_complete
    Sim-->>Hub: Live ball seq=16
    Hub-->>Client: ball seq=16 (live!)
```

**Why `seq` stays monotonic forever on the looping `demo` match:**
Each full 2-innings simulation increments `cycle` while keeping `seq` strictly increasing forever (`uk_balls_match_seq`). Scorecards aggregate only the active `cycle`, so scores cleanly reset to `0/0` without ever breaking a reconnecting client's cursor.

## How We Stop the AI from Inventing Stats

1. **Deterministic Single Source of Truth**: Spring Boot calculates every scorecard field (runs, wickets, legal balls, overs, CRR, target, RRR, extras breakdown, batter/bowler tables, fall of wickets) strictly from persisted `balls` rows—zero duplicated counter drift.
2. **Pre-LLM Out-of-Scope Guardrail**: Questions that stored ball data cannot answer (weather, player age/personal life, betting odds, future predictions, historical World Cup trivia) are immediately refused before calling an LLM.
3. **Strict Context-Only Prompt**: The LLM receives only the compact serialized match-context JSON and is instructed to output `REFUSE:` if the answer isn't present.
4. **Post-Generation Numeric Verifier**: Every number in the LLM's response is extracted via regex and checked against the allow-list of all numbers present in `matchContext` (plus exact derived values like `runsNeeded` and `ballsRemaining`). If any ungrounded number appears, the LLM response is rejected and replaced by the verified deterministic cricket stats solver.
5. **Non-Blocking Commentary Pipeline**: Every ball is broadcast immediately with instant fact-based commentary (`< 50ms`). The async AI commentary worker enhances the line in the background, updates `balls.commentary`, and sends a `commentary_update` event—so slow LLM latency can never stall the live ball stream.

## What Breaks First at 100,000 Concurrent Fans (and How We'd Scale It)

1. **First bottleneck — Single-node WebSocket sockets, RAM & fan-out CPU**:
   - 100k open TLS WebSocket connections consume ~2–6 GB of JVM heap/direct buffers and saturate a single NIC/event loop during simultaneous 25 KB/s ball bursts.
   - **Fix**: Horizontally scale stateless WS edge gateways (e.g., 20 nodes × 5k conns, or Netty/Go/Elixir edge fan-out nodes) subscribed to Redis Cluster / NATS / Kafka fan-out topics. Use **coalesced pre-serialized ByteBuffers** (already serialized once per event here) and per-region edge POPs.
2. **Second bottleneck — Database read/write storm on reconnect & scorecard polling**:
   - After a brief stadium cell-tower blip, 50k clients reconnecting simultaneously with `?since=<seq>` would hammer Postgres with range queries.
   - **Fix**: Serve the hot tail of the last ~500 balls directly from a **Redis Stream / ring buffer in memory** with jittered exponential backoff on client reconnects, and cache `GET /api/matches/:id` in Redis with a 500ms TTL / write-through update.
3. **Third bottleneck — Prediction scoring & leaderboard recomputation**:
   - At 100k fans predicting every over, updating 100k rows inside the ball-recording transaction will hold row locks and delay the live feed.
   - **Fix**: Move scoring to an async Kafka/queue consumer batch-updating partitions, maintain the leaderboard in a **Redis Sorted Set (`ZINCRBY`)** for $O(\log N)$ updates and $O(\log N + K)$ top-100 reads.
4. **Fourth bottleneck — LLM rate limits & cost during wickets/boundaries**:
   - Never invoke an LLM per user for commentary—we already generate **once per ball** and fan out the same line to all fans! For "Ask the match" at 100k fans, add semantic/exact-intent caching (keyed by `(matchId, seq, normalizedIntent)`) and route common stat queries directly to the deterministic solver at zero token cost.

## Key Design Trade-Offs

- **Native WebSocket over STOMP/Socket.IO**: Lower wire overhead, simpler contract compliance for automated tests, and full control over the per-session replay buffer state machine.
- **Spring Boot + FastAPI split**: Keeps transactional durability, security, scheduling, and high-concurrency WS fan-out in JVM/Spring Boot while isolating LLM prompts, guardrails, moderation, and Python ecosystem flexibility in FastAPI.
- **H2 (PG mode) local fallback + PostgreSQL in Docker**: Zero-setup local runs and lightning-fast CI tests without sacrificing real Postgres/Redis deployment fidelity.
