package live.krikbuzz.controller;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import live.krikbuzz.model.*;
import live.krikbuzz.repository.*;
import live.krikbuzz.security.UserPrincipal;
import live.krikbuzz.service.*;
import live.krikbuzz.websocket.EventBroadcaster;
import live.krikbuzz.websocket.MatchWebSocketHandler;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.*;

@RestController
@RequestMapping("/api/matches")
public class MatchController {

    private final MatchRepository matchRepository;
    private final BallRepository ballRepository;
    private final ChatMessageRepository chatRepository;
    private final InningsSummaryRepository summaryRepository;
    private final ScorecardService scorecardService;
    private final PredictionService predictionService;
    private final MatchSimulatorService simulatorService;
    private final ChatRateLimiter chatRateLimiter;
    private final AiServiceClient aiServiceClient;
    private final EventBroadcaster eventBroadcaster;
    private final MatchWebSocketHandler wsHandler;
    private final ObjectMapper objectMapper;

    public MatchController(
            MatchRepository matchRepository,
            BallRepository ballRepository,
            ChatMessageRepository chatRepository,
            InningsSummaryRepository summaryRepository,
            ScorecardService scorecardService,
            PredictionService predictionService,
            MatchSimulatorService simulatorService,
            ChatRateLimiter chatRateLimiter,
            AiServiceClient aiServiceClient,
            EventBroadcaster eventBroadcaster,
            MatchWebSocketHandler wsHandler,
            ObjectMapper objectMapper) {
        this.matchRepository = matchRepository;
        this.ballRepository = ballRepository;
        this.chatRepository = chatRepository;
        this.summaryRepository = summaryRepository;
        this.scorecardService = scorecardService;
        this.predictionService = predictionService;
        this.simulatorService = simulatorService;
        this.chatRateLimiter = chatRateLimiter;
        this.aiServiceClient = aiServiceClient;
        this.eventBroadcaster = eventBroadcaster;
        this.wsHandler = wsHandler;
        this.objectMapper = objectMapper;
    }

    @GetMapping
    public Map<String, Object> listMatches() {
        List<MatchEntity> matches = matchRepository.findAll();
        List<Map<String, Object>> result = new ArrayList<>();
        for (MatchEntity m : matches) {
            List<BallEntity> cycleBalls = ballRepository.findByMatchIdAndCycleOrderBySeqAsc(m.getId(), m.getCurrentCycle());
            Map<String, Object> view = scorecardService.buildFullMatchView(m, cycleBalls);
            view.put("connectedClients", wsHandler.getConnectedCount(m.getId()));
            view.put("simulatorIntervalMs", simulatorService.getIntervalMs());
            result.add(view);
        }
        return Map.of("matches", result);
    }

    @GetMapping("/{id}")
    public Map<String, Object> getMatch(@PathVariable String id) {
        MatchEntity match = getMatchOrThrow(id);
        List<BallEntity> cycleBalls = ballRepository.findByMatchIdAndCycleOrderBySeqAsc(id, match.getCurrentCycle());
        Map<String, Object> view = scorecardService.buildFullMatchView(match, cycleBalls);
        view.put("connectedClients", wsHandler.getConnectedCount(id));
        view.put("simulatorIntervalMs", simulatorService.getIntervalMs());
        view.put("simulatorBaseIntervalMs", simulatorService.getBaseIntervalMs());

        // Attach persisted AI innings summaries (G2) for current cycle
        List<InningsSummaryEntity> summaries = summaryRepository
                .findByMatchIdAndCycleOrderByInningsAsc(id, match.getCurrentCycle());
        List<Map<String, Object>> summaryMaps = new ArrayList<>();
        for (InningsSummaryEntity s : summaries) {
            List<String> highlights = List.of();
            try {
                highlights = objectMapper.readValue(s.getHighlightsJson(), new TypeReference<>() {});
            } catch (Exception ignored) {}
            summaryMaps.add(Map.of(
                    "innings", s.getInnings(),
                    "title", s.getTitle(),
                    "highlights", highlights,
                    "source", s.getSource()
            ));
        }
        view.put("inningsSummaries", summaryMaps);

        // Include recent 30 balls for quick initial hydration
        int from = Math.max(0, cycleBalls.size() - 30);
        List<Map<String, Object>> recent = cycleBalls.subList(from, cycleBalls.size()).stream()
                .map(b -> MatchWebSocketHandler.toBallMessage(b, true))
                .toList();
        view.put("recentBalls", recent);
        return view;
    }

    @GetMapping("/{id}/balls")
    public Map<String, Object> getBallsSince(
            @PathVariable String id,
            @RequestParam(name = "since", defaultValue = "0") long since) {
        getMatchOrThrow(id);
        List<BallEntity> balls = ballRepository.findByMatchIdAndSeqGreaterThanOrderBySeqAsc(id, since);
        List<Map<String, Object>> payload = balls.stream()
                .map(b -> MatchWebSocketHandler.toBallMessage(b, true))
                .toList();
        return Map.of("balls", payload);
    }

    @PostMapping("/{id}/simulate")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<Map<String, Object>> simulate(
            @PathVariable String id,
            jakarta.servlet.http.HttpServletRequest httpReq) {
        getMatchOrThrow(id);
        SimulateRequest req = null;
        try {
            byte[] raw = httpReq.getInputStream().readAllBytes();
            if (raw.length > 0) {
                req = objectMapper.readValue(raw, SimulateRequest.class);
            }
        } catch (Exception ignored) {
            req = null;
        }
        String action = (req == null || req.action() == null || req.action().isBlank())
                ? "step"
                : req.action().trim().toLowerCase();

        return switch (action) {
            case "start" -> {
                MatchEntity m = simulatorService.setSimulatorRunning(id, true);
                yield ResponseEntity.ok(Map.of("status", "running", "simulatorRunning", m.isSimulatorRunning()));
            }
            case "stop", "pause" -> {
                MatchEntity m = simulatorService.setSimulatorRunning(id, false);
                yield ResponseEntity.ok(Map.of("status", "paused", "simulatorRunning", m.isSimulatorRunning()));
            }
            case "reset" -> {
                MatchEntity m = simulatorService.resetMatchCycle(id);
                yield ResponseEntity.ok(Map.of("status", "reset", "cycle", m.getCurrentCycle(), "currentSeq", m.getCurrentSeq()));
            }
            case "speed" -> {
                long requested = (req != null && req.intervalMs() != null) ? req.intervalMs() : 2500L;
                long applied = simulatorService.setIntervalMs(requested);
                yield ResponseEntity.ok(Map.of("status", "ok", "intervalMs", applied));
            }
            case "step" -> {
                int count = (req != null && req.count() != null) ? Math.max(1, Math.min(req.count(), 12)) : 1;
                List<Map<String, Object>> emitted = new ArrayList<>();
                for (int i = 0; i < count; i++) {
                    BallEntity ball = simulatorService.simulateNextBall(id);
                    emitted.add(MatchWebSocketHandler.toBallMessage(ball, false));
                }
                yield ResponseEntity.ok(Map.of(
                        "status", "ok",
                        "ball", emitted.get(emitted.size() - 1),
                        "balls", emitted
                ));
            }
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Unknown action. Use: step, start, stop, speed, or reset.");
        };
    }

    @PostMapping("/{id}/predictions")
    public ResponseEntity<Map<String, Object>> createPrediction(
            @PathVariable String id,
            @Valid @RequestBody PredictionRequest req,
            @AuthenticationPrincipal UserPrincipal principal) {
        if (principal == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        PredictionEntity created = predictionService.submitPrediction(
                id, principal, req.innings(), req.over(), req.bucket());
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of(
                "prediction", PredictionService.toMap(created)
        ));
    }

    @GetMapping("/{id}/predictions/me")
    public Map<String, Object> myPredictions(
            @PathVariable String id,
            @AuthenticationPrincipal UserPrincipal principal) {
        if (principal == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        getMatchOrThrow(id);
        return Map.of("predictions", predictionService.getUserPredictions(id, principal.id()));
    }

    @GetMapping("/{id}/leaderboard")
    public Map<String, Object> leaderboard(@PathVariable String id) {
        getMatchOrThrow(id);
        return Map.of(
                "matchId", id,
                "leaderboard", predictionService.getLeaderboard(id)
        );
    }

    @GetMapping("/{id}/chat")
    public Map<String, Object> getChat(
            @PathVariable String id,
            @RequestParam(defaultValue = "50") int limit) {
        getMatchOrThrow(id);
        int capped = Math.max(1, Math.min(limit, 100));
        List<ChatMessageEntity> desc = chatRepository.findByMatchIdOrderByCreatedAtDesc(id, PageRequest.of(0, capped));
        List<Map<String, Object>> messages = new ArrayList<>(desc.stream().map(MatchController::toChatMap).toList());
        Collections.reverse(messages);
        return Map.of("messages", messages);
    }

    @PostMapping("/{id}/chat")
    public ResponseEntity<Map<String, Object>> postChat(
            @PathVariable String id,
            @Valid @RequestBody ChatRequest req,
            @AuthenticationPrincipal UserPrincipal principal) {
        if (principal == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        getMatchOrThrow(id);
        String text = req.text().trim();
        if (text.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Chat message cannot be empty.");
        }

        // 1. Sliding-window rate limit: 5 messages per 10 seconds
        var rl = chatRateLimiter.tryConsume(principal.id(), id);
        if (!rl.allowed()) {
            return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                    .header(HttpHeaders.RETRY_AFTER, String.valueOf(rl.retryAfterSeconds()))
                    .body(Map.of(
                            "error", "Rate limit exceeded (max 5 messages per 10 seconds). Please slow down.",
                            "retryAfterSeconds", rl.retryAfterSeconds()
                    ));
        }

        // 2. AI Moderation — blocks abuse with HTTP 422
        Map<String, Object> mod = aiServiceClient.moderate(text);
        boolean allowed = Boolean.TRUE.equals(mod.get("allowed"));
        if (!allowed) {
            return ResponseEntity.status(HttpStatus.UNPROCESSABLE_ENTITY).body(Map.of(
                    "error", "Message blocked by AI moderation",
                    "reason", String.valueOf(mod.getOrDefault("reason", "Violates community guidelines.")),
                    "categories", mod.getOrDefault("categories", List.of()),
                    "source", String.valueOf(mod.getOrDefault("source", "moderation"))
            ));
        }

        // 3. Persist and broadcast live
        ChatMessageEntity msg = new ChatMessageEntity();
        msg.setMatchId(id);
        msg.setUserId(principal.id());
        msg.setUserName(principal.name());
        msg.setUserRole(principal.role());
        msg.setText(text);
        msg.setCreatedAt(Instant.now());
        msg = chatRepository.save(msg);

        Map<String, Object> payload = toChatMap(msg);
        eventBroadcaster.publish(id, Map.of(
                "type", "chat",
                "matchId", id,
                "message", payload
        ));

        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of(
                "message", payload,
                "remainingInWindow", rl.remaining()
        ));
    }

    @PostMapping("/{id}/ask")
    public Map<String, Object> ask(
            @PathVariable String id,
            @Valid @RequestBody AskRequest req) {
        MatchEntity match = getMatchOrThrow(id);
        List<BallEntity> cycleBalls = ballRepository.findByMatchIdAndCycleOrderBySeqAsc(id, match.getCurrentCycle());
        Map<String, Object> ctx = scorecardService.buildAiContext(match, cycleBalls);
        return aiServiceClient.ask(req.question().trim(), ctx);
    }

    private MatchEntity getMatchOrThrow(String id) {
        return matchRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Match not found: " + id));
    }

    private static Map<String, Object> toChatMap(ChatMessageEntity m) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("id", m.getId());
        map.put("matchId", m.getMatchId());
        map.put("userId", m.getUserId());
        map.put("userName", m.getUserName());
        map.put("userRole", m.getUserRole());
        map.put("text", m.getText());
        map.put("createdAt", m.getCreatedAt().toString());
        return map;
    }

    public record SimulateRequest(String action, Integer count, Long intervalMs) {}

    public record PredictionRequest(
            @NotNull Integer innings,
            @NotNull Integer over,
            @NotBlank String bucket
    ) {}

    public record ChatRequest(
            @NotBlank @Size(max = 300) String text
    ) {}

    public record AskRequest(
            @NotBlank @Size(max = 500) String question
    ) {}
}
