#!/usr/bin/env node
/**
 * Krikbuzz Live — End-to-End Contract & 50-Client Realtime Load Test
 *
 * Uses Node 22+ built-in fetch and WebSocket (zero external dependencies).
 * Usage: node scripts/verify_live.mjs [http://localhost:8080]
 */

const BASE = (process.argv[2] || 'http://localhost:8080').replace(/\/$/, '');
const WS_BASE = BASE.replace(/^http/, 'ws');
const CLIENT_COUNT = 50;

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function jsonReq(path, options = {}) {
  const { headers, ...rest } = options;
  const res = await fetch(`${BASE}${path}`, {
    ...rest,
    headers: { 'Content-Type': 'application/json', ...(headers || {}) },
  });
  let body = {};
  try {
    body = await res.json();
  } catch {
    body = {};
  }
  return { status: res.status, body };
}

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => reject(new Error(`WS connect timeout: ${url}`)), 6000);
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve(ws);
    });
    ws.addEventListener('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function main() {
  console.log(`\n🏏 Testing Krikbuzz Live at ${BASE}`);

  // 1. Health
  const health = await jsonReq('/api/health');
  assert(health.status === 200 && health.body.status === 'ok', 'GET /api/health failed');
  console.log(`✅ GET /api/health -> ok (instance=${health.body.instance}, redis=${health.body.redisPubSub})`);

  // 2. Auth: signup fan + login admin
  const email = `loadtest_${Date.now()}@krikbuzz.live`;
  const signup = await jsonReq('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'Password123!', name: 'Load Fan' }),
  });
  assert(signup.status === 201 && signup.body.token && signup.body.user.role === 'fan', 'Signup failed');
  const fanToken = signup.body.token;
  console.log('✅ POST /api/auth/signup -> 201 (role=fan enforced server-side)');

  const adminLogin = await jsonReq('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: process.env.SEED_ADMIN_EMAIL || 'admin@krikbuzz.live',
      password: process.env.SEED_ADMIN_PASSWORD || 'Admin@123',
    }),
  });
  assert(adminLogin.status === 200 && adminLogin.body.user.role === 'admin', 'Admin login failed');
  const adminToken = adminLogin.body.token;
  console.log('✅ POST /api/auth/login (admin) -> 200');

  // 3. RBAC: fan blocked from /simulate
  const fanSim = await jsonReq('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ action: 'step' }),
  });
  assert(fanSim.status === 403, `Expected 403 for fan /simulate, got ${fanSim.status}`);
  console.log('✅ RBAC: fan calling POST /api/matches/demo/simulate -> 403 Forbidden');

  // 4. Pause auto-simulator briefly so load test timing is super clean
  await jsonReq('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ action: 'stop' }),
  });

  // 5. GET /api/matches
  const matches = await jsonReq('/api/matches');
  assert(matches.status === 200 && matches.body.matches.some((m) => m.id === 'demo'), 'demo match missing');
  console.log('✅ GET /api/matches -> demo match present');

  // 6. Connect 50 concurrent WebSocket clients & trigger a live ball
  console.log(`\n⚡ Opening ${CLIENT_COUNT} concurrent WebSocket clients...`);
  const clients = await Promise.all(
    Array.from({ length: CLIENT_COUNT }, () => connectWs(`${WS_BASE}/ws?matchId=demo`))
  );

  let targetSeq = null;
  const receivedAt = new Map();

  const waitAll = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error(`Only ${receivedAt.size}/${CLIENT_COUNT} clients received seq=${targetSeq}`));
    }, 5000);

    clients.forEach((ws, idx) => {
      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'ball' && (targetSeq === null || msg.seq === targetSeq)) {
            if (!receivedAt.has(idx)) {
              receivedAt.set(idx, { seq: msg.seq, at: performance.now() });
            }
            if (receivedAt.size === CLIENT_COUNT) {
              clearTimeout(timeout);
              resolve();
            }
          }
        } catch {
          // ignore
        }
      });
    });
  });

  const triggerStart = performance.now();
  const sim = await jsonReq('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ action: 'step' }),
  });
  assert(sim.status === 200 && sim.body.ball, `Admin simulate step failed: status=${sim.status} body=${JSON.stringify(sim.body)}`);
  targetSeq = sim.body.ball.seq;
  await waitAll;

  const latencies = [...receivedAt.values()].map((r) => r.at - triggerStart).sort((a, b) => a - b);
  const p50 = latencies[Math.floor(latencies.length * 0.5)].toFixed(1);
  const p95 = latencies[Math.floor(latencies.length * 0.95)].toFixed(1);
  const max = latencies[latencies.length - 1].toFixed(1);
  assert(Number(max) < 1000, `Fan-out exceeded 1000ms SLA: max=${max}ms`);
  console.log(
    `✅ 50-client WS fan-out for seq #${targetSeq}: p50=${p50}ms | p95=${p95}ms | max=${max}ms (< 1000ms SLA!)`
  );

  // Close all 50 clients
  clients.forEach((ws) => ws.close());

  // 7. Reconnect replay test: advance 3 balls, reconnect with since=targetSeq
  const missedSeqs = [];
  for (let i = 0; i < 3; i++) {
    const s = await jsonReq('/api/matches/demo/simulate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ action: 'step' }),
    });
    missedSeqs.push(s.body.ball.seq);
  }

  const replayed = [];
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${targetSeq}`);
    const t = setTimeout(() => reject(new Error('Replay timeout')), 4000);
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'ball') {
        replayed.push(msg.seq);
      } else if (msg.type === 'replay_complete') {
        clearTimeout(t);
        ws.close();
        resolve();
      }
    });
  });

  assert(
    JSON.stringify(replayed) === JSON.stringify(missedSeqs),
    `Replay mismatch: expected ${JSON.stringify(missedSeqs)}, got ${JSON.stringify(replayed)}`
  );
  console.log(`✅ WS reconnect replay (?since=${targetSeq}) delivered exact missed seqs: [${replayed.join(', ')}]`);

  // 8. REST replay endpoint
  const ballsApi = await jsonReq(`/api/matches/demo/balls?since=${targetSeq}`);
  assert(
    ballsApi.status === 200 &&
      JSON.stringify(ballsApi.body.balls.map((b) => b.seq)) === JSON.stringify(missedSeqs),
    'GET /balls?since= mismatch'
  );
  console.log('✅ GET /api/matches/demo/balls?since= matches exact missed sequence');

  // 9. Chat AI moderation (422) & rate limit (429)
  const abuse = await jsonReq('/api/matches/demo/chat', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ text: 'you are an idiot' }),
  });
  assert(abuse.status === 422, `Expected 422 from AI moderation, got ${abuse.status}`);
  console.log('✅ Chat AI moderation blocked abuse -> HTTP 422');

  const okChat = await jsonReq('/api/matches/demo/chat', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ text: 'Awesome batting display!' }),
  });
  assert(okChat.status === 201, `Expected 201 for clean chat, got ${okChat.status}`);
  console.log('✅ Clean fan chat message accepted -> HTTP 201');

  // 10. Ask the match (grounded + out-of-scope refusal)
  const askGood = await jsonReq('/api/matches/demo/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'Who is the top scorer?' }),
  });
  assert(askGood.status === 200 && askGood.body.answer && askGood.body.refused === false, 'Ask top scorer failed');
  console.log(`✅ Ask AI (grounded): "${askGood.body.answer}"`);

  const askRefuse = await jsonReq('/api/matches/demo/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'What is the weather at the stadium?' }),
  });
  assert(askRefuse.status === 200 && askRefuse.body.refused === true, 'Ask weather should be refused');
  console.log('✅ Ask AI (guardrail): properly refused out-of-scope weather question');

  // 11. Leaderboard
  const lb = await jsonReq('/api/matches/demo/leaderboard');
  assert(lb.status === 200 && Array.isArray(lb.body.leaderboard), 'Leaderboard failed');
  console.log('✅ GET /api/matches/demo/leaderboard -> ok');

  // Resume auto-simulator!
  await jsonReq('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ action: 'start' }),
  });
  console.log('\n🎉 ALL CONTRACT, REALTIME, REPLAY, AI & 50-CLIENT LOAD CHECKS PASSED!\n');
}

main().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
