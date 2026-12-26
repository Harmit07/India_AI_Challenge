package live.krikbuzz.websocket;

import com.fasterxml.jackson.databind.ObjectMapper;
import live.krikbuzz.model.BallEntity;
import live.krikbuzz.repository.BallRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import org.springframework.web.util.UriComponentsBuilder;

import java.io.IOException;
import java.net.URI;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.Executor;

/**
 * Native WebSocket hub at /ws?matchId=<id>&since=<seq>.
 *
 * Implements buffer-then-flush reconnect replay so reconnecting clients NEVER miss
 * a ball, NEVER see duplicates, and ALWAYS receive ball messages in strict ascending seq order.
 */
@Component
public class MatchWebSocketHandler extends TextWebSocketHandler {

    private static final Logger log = LoggerFactory.getLogger(MatchWebSocketHandler.class);

    private final BallRepository ballRepository;
    private final ObjectMapper objectMapper;
    private final Executor wsBroadcastExecutor;

    // matchId -> (sessionId -> SessionState)
    private final ConcurrentHashMap<String, ConcurrentHashMap<String, SessionState>> matchSessions =
            new ConcurrentHashMap<>();

    public MatchWebSocketHandler(
            BallRepository ballRepository,
            ObjectMapper objectMapper,
            @Qualifier("wsBroadcastExecutor") Executor wsBroadcastExecutor) {
        this.ballRepository = ballRepository;
        this.objectMapper = objectMapper;
        this.wsBroadcastExecutor = wsBroadcastExecutor;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession session) {
        URI uri = session.getUri();
        String matchId = "demo";
        Long since = null;

        if (uri != null) {
            var params = UriComponentsBuilder.fromUri(uri).build().getQueryParams();
            String m = params.getFirst("matchId");
            if (m != null && !m.isBlank()) {
                matchId = m.trim();
            }
            String s = params.getFirst("since");
            if (s != null && !s.isBlank()) {
                try {
                    since = Long.parseLong(s.trim());
                } catch (NumberFormatException ignored) {
                    since = null;
                }
            }
        }

        final String targetMatchId = matchId;
        final Long replaySince = since;

        SessionState state = new SessionState(session, targetMatchId, replaySince != null);
        matchSessions.computeIfAbsent(targetMatchId, k -> new ConcurrentHashMap<>())
                .put(session.getId(), state);

        // Buffer-then-flush replay so live deliveries arriving mid-replay are ordered seamlessly
        if (replaySince != null) {
            try {
                List<BallEntity> missed = ballRepository
                        .findByMatchIdAndSeqGreaterThanOrderBySeqAsc(targetMatchId, replaySince);
                long lastSeq = replaySince;
                synchronized (state.sendLock) {
                    for (BallEntity ball : missed) {
                        Map<String, Object> msg = toBallMessage(ball, true);
                        sendRawLocked(state, objectMapper.writeValueAsString(msg));
                        lastSeq = Math.max(lastSeq, ball.getSeq());
                    }
                    state.lastSentSeq = lastSeq;

                    // Drain live events buffered during replay in strict ascending order
                    List<PendingEvent> drained = new ArrayList<>();
                    PendingEvent ev;
                    while ((ev = state.pending.poll()) != null) {
                        drained.add(ev);
                    }
                    drained.sort(Comparator.comparingLong(e -> e.seq != null ? e.seq : Long.MAX_VALUE));
                    for (PendingEvent pendingEv : drained) {
                        if ("ball".equals(pendingEv.type) && pendingEv.seq != null) {
                            if (pendingEv.seq <= state.lastSentSeq) {
                                continue;
                            }
                            state.lastSentSeq = pendingEv.seq;
                        }
                        sendRawLocked(state, pendingEv.json);
                    }
                    state.replaying = false;

                    Map<String, Object> done = new LinkedHashMap<>();
                    done.put("type", "replay_complete");
                    done.put("matchId", targetMatchId);
                    done.put("replayedCount", missed.size());
                    done.put("lastSeq", state.lastSentSeq);
                    sendRawLocked(state, objectMapper.writeValueAsString(done));
                }
            } catch (Exception e) {
                log.warn("Replay failed for session {} match {}: {}", session.getId(), targetMatchId, e.getMessage());
                synchronized (state.sendLock) {
                    state.replaying = false;
                }
            }
        } else {
            try {
                long currentSeq = ballRepository.findMaxSeqByMatchId(targetMatchId);
                synchronized (state.sendLock) {
                    state.lastSentSeq = currentSeq;
                    state.replaying = false;
                    Map<String, Object> hello = Map.of(
                            "type", "connected",
                            "matchId", targetMatchId,
                            "currentSeq", currentSeq
                    );
                    sendRawLocked(state, objectMapper.writeValueAsString(hello));
                }
            } catch (Exception e) {
                synchronized (state.sendLock) {
                    state.replaying = false;
                }
            }
        }
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) {
        String payload = message.getPayload();
        if (payload == null) return;
        if (payload.equalsIgnoreCase("ping") || payload.contains("\"type\":\"ping\"")) {
            try {
                synchronized (session) {
                    if (session.isOpen()) {
                        session.sendMessage(new TextMessage("{\"type\":\"pong\"}"));
                    }
                }
            } catch (IOException ignored) {
            }
        }
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        removeSession(session);
    }

    @Override
    public void handleTransportError(WebSocketSession session, Throwable exception) {
        removeSession(session);
    }

    private void removeSession(WebSocketSession session) {
        for (var map : matchSessions.values()) {
            map.remove(session.getId());
        }
    }

    public int getConnectedCount(String matchId) {
        var map = matchSessions.get(matchId);
        return map == null ? 0 : map.size();
    }

    public int getTotalConnectedCount() {
        return matchSessions.values().stream().mapToInt(ConcurrentHashMap::size).sum();
    }

    /**
     * Broadcasts an already-serialized JSON frame to every connected client for a match.
     * Uses parallel executor dispatch for high fan-out (50–1000+ clients well under 1s).
     */
    public void broadcastPreSerialized(String matchId, String type, Long seq, String json) {
        ConcurrentHashMap<String, SessionState> sessions = matchSessions.get(matchId);
        if (sessions == null || sessions.isEmpty()) {
            return;
        }
        for (SessionState state : sessions.values()) {
            wsBroadcastExecutor.execute(() -> deliverToSession(state, type, seq, json));
        }
    }

    private void deliverToSession(SessionState state, String type, Long seq, String json) {
        if (!state.session.isOpen()) {
            removeSession(state.session);
            return;
        }
        synchronized (state.sendLock) {
            if (state.replaying) {
                state.pending.offer(new PendingEvent(type, seq, json));
                return;
            }
            if ("ball".equals(type) && seq != null) {
                if (seq <= state.lastSentSeq) {
                    return;
                }
                state.lastSentSeq = seq;
            }
            sendRawLocked(state, json);
        }
    }

    private void sendRawLocked(SessionState state, String json) {
        try {
            if (state.session.isOpen()) {
                state.session.sendMessage(new TextMessage(json));
            }
        } catch (IOException | IllegalStateException e) {
            removeSession(state.session);
        }
    }

    public static Map<String, Object> toBallMessage(BallEntity b, boolean replayed) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("type", "ball");
        m.put("matchId", b.getMatchId());
        m.put("seq", b.getSeq());
        m.put("cycle", b.getCycle());
        m.put("innings", b.getInnings());
        m.put("over", b.getOverNumber());
        m.put("ballInOver", b.getBallInOver());
        m.put("overLabel", b.getOverLabel());
        m.put("battingTeam", b.getBattingTeam());
        m.put("bowlingTeam", b.getBowlingTeam());
        m.put("batter", b.getBatter());
        m.put("nonStriker", b.getNonStriker());
        m.put("bowler", b.getBowler());
        m.put("runsOffBat", b.getRunsOffBat());
        m.put("extras", b.getExtras());
        m.put("extraType", b.getExtraType());
        m.put("totalRuns", b.getTotalRuns());
        m.put("isLegal", b.isLegal());
        m.put("isWicket", b.isWicket());
        m.put("wicketType", b.getWicketType());
        m.put("dismissedBatter", b.getDismissedBatter());
        m.put("badge", b.getBadge());
        m.put("commentary", b.getCommentary());
        m.put("commentarySource", b.getCommentarySource());
        m.put("timestamp", b.getTimestamp().toString());
        m.put("replayed", replayed);
        m.put("scorecard", Map.of(
                "innings", b.getInnings(),
                "runs", b.getScoreRunsSnapshot(),
                "wickets", b.getScoreWicketsSnapshot(),
                "legalBalls", b.getLegalBallsSnapshot(),
                "overs", formatOvers(b.getLegalBallsSnapshot()),
                "runRate", b.getRunRateSnapshot()
        ));
        return m;
    }

    private static String formatOvers(int legalBalls) {
        return (legalBalls / 6) + "." + (legalBalls % 6);
    }

    private static final class PendingEvent {
        final String type;
        final Long seq;
        final String json;

        PendingEvent(String type, Long seq, String json) {
            this.type = type;
            this.seq = seq;
            this.json = json;
        }
    }

    private static final class SessionState {
        final WebSocketSession session;
        final String matchId;
        final Object sendLock = new Object();
        final ConcurrentLinkedQueue<PendingEvent> pending = new ConcurrentLinkedQueue<>();
        volatile boolean replaying;
        long lastSentSeq = -1L;

        SessionState(WebSocketSession session, String matchId, boolean replaying) {
            this.session = session;
            this.matchId = matchId;
            this.replaying = replaying;
        }
    }
}
