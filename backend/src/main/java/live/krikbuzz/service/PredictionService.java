package live.krikbuzz.service;

import live.krikbuzz.model.BallEntity;
import live.krikbuzz.model.MatchEntity;
import live.krikbuzz.model.PredictionEntity;
import live.krikbuzz.repository.BallRepository;
import live.krikbuzz.repository.MatchRepository;
import live.krikbuzz.repository.PredictionRepository;
import live.krikbuzz.security.UserPrincipal;
import live.krikbuzz.websocket.EventBroadcaster;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.*;

/**
 * M4: Predictions before each over, locked once the over starts,
 * no double predictions per fan per over, scored immediately when the over completes
 * (10 pts exact bucket, 3 pts adjacent bucket, 0 pts miss), live leaderboard.
 */
@Service
public class PredictionService {

    private static final List<String> BUCKETS = List.of("0-5", "6-10", "11+");

    private final PredictionRepository predictionRepository;
    private final MatchRepository matchRepository;
    private final BallRepository ballRepository;
    private final EventBroadcaster eventBroadcaster;

    public PredictionService(
            PredictionRepository predictionRepository,
            MatchRepository matchRepository,
            BallRepository ballRepository,
            EventBroadcaster eventBroadcaster) {
        this.predictionRepository = predictionRepository;
        this.matchRepository = matchRepository;
        this.ballRepository = ballRepository;
        this.eventBroadcaster = eventBroadcaster;
    }

    public static String runsToBucket(int runs) {
        if (runs <= 5) return "0-5";
        if (runs <= 10) return "6-10";
        return "11+";
    }

    public static int bucketIndex(String bucket) {
        return BUCKETS.indexOf(bucket);
    }

    public static ScoringOutcome scoreBucket(String predicted, int actualRuns) {
        String actualBucket = runsToBucket(actualRuns);
        int dist = Math.abs(bucketIndex(predicted) - bucketIndex(actualBucket));
        if (dist == 0) return new ScoringOutcome(10, "EXACT", actualBucket);
        if (dist == 1) return new ScoringOutcome(3, "ADJACENT", actualBucket);
        return new ScoringOutcome(0, "MISS", actualBucket);
    }

    @Transactional
    public PredictionEntity submitPrediction(String matchId, UserPrincipal user, int innings, int over, String rawBucket) {
        String bucket = rawBucket == null ? "" : rawBucket.trim();
        if (!BUCKETS.contains(bucket)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Bucket must be one of: 0-5, 6-10, 11+");
        }

        MatchEntity match = matchRepository.findById(matchId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Match not found"));

        if (innings < 1 || innings > 2) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Innings must be 1 or 2");
        }
        if (over < 1 || over > match.getOversPerInnings()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Over must be between 1 and " + match.getOversPerInnings());
        }

        // Enforce server-side locking once the over has started
        if (match.getCurrentInnings() > innings || "COMPLETED".equals(match.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Predictions are locked: innings " + innings + " has already ended.");
        }
        boolean overStarted = ballRepository.existsByMatchIdAndCycleAndInningsAndOverNumber(
                matchId, match.getCurrentCycle(), innings, over);
        if (overStarted) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Predictions are locked: over " + over + " of innings " + innings + " has already started.");
        }

        // Enforce one prediction per fan per over (backed by DB unique constraint)
        if (predictionRepository.existsByMatchIdAndCycleAndUserIdAndInningsAndOverNumber(
                matchId, match.getCurrentCycle(), user.id(), innings, over)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "You have already predicted innings " + innings + ", over " + over + ".");
        }

        PredictionEntity p = new PredictionEntity();
        p.setMatchId(matchId);
        p.setCycle(match.getCurrentCycle());
        p.setUserId(user.id());
        p.setUserName(user.name());
        p.setInnings(innings);
        p.setOverNumber(over);
        p.setBucket(bucket);
        p.setStatus("PENDING");
        p.setPoints(0);

        try {
            return predictionRepository.save(p);
        } catch (DataIntegrityViolationException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "You have already predicted innings " + innings + ", over " + over + ".");
        }
    }

    /**
     * Called inside the ball-recording transaction when the 6th legal ball completes an over.
     */
    @Transactional
    public List<PredictionEntity> scoreCompletedOver(String matchId, int cycle, int innings, int overNumber) {
        List<PredictionEntity> pending = predictionRepository
                .findByMatchIdAndCycleAndInningsAndOverNumberAndStatus(matchId, cycle, innings, overNumber, "PENDING");
        if (pending.isEmpty()) {
            return List.of();
        }

        List<BallEntity> overBalls = ballRepository
                .findByMatchIdAndCycleAndInningsAndOverNumberOrderBySeqAsc(matchId, cycle, innings, overNumber);
        int actualRuns = overBalls.stream().mapToInt(BallEntity::getTotalRuns).sum();
        Instant now = Instant.now();

        List<Map<String, Object>> scoredSummaries = new ArrayList<>();
        for (PredictionEntity p : pending) {
            ScoringOutcome outcome = scoreBucket(p.getBucket(), actualRuns);
            p.setActualRuns(actualRuns);
            p.setActualBucket(outcome.actualBucket());
            p.setPoints(outcome.points());
            p.setOutcome(outcome.label());
            p.setStatus("SCORED");
            p.setScoredAt(now);
            scoredSummaries.add(Map.of(
                    "userId", p.getUserId(),
                    "userName", p.getUserName(),
                    "innings", innings,
                    "over", overNumber,
                    "predicted", p.getBucket(),
                    "actualRuns", actualRuns,
                    "actualBucket", outcome.actualBucket(),
                    "points", outcome.points(),
                    "outcome", outcome.label()
            ));
        }
        predictionRepository.saveAll(pending);

        // Broadcast prediction results and updated leaderboard live
        eventBroadcaster.publish(matchId, Map.of(
                "type", "prediction_scored",
                "matchId", matchId,
                "innings", innings,
                "over", overNumber,
                "actualRuns", actualRuns,
                "actualBucket", runsToBucket(actualRuns),
                "results", scoredSummaries
        ));
        eventBroadcaster.publish(matchId, Map.of(
                "type", "leaderboard",
                "matchId", matchId,
                "leaderboard", getLeaderboard(matchId)
        ));
        return pending;
    }

    public List<Map<String, Object>> getUserPredictions(String matchId, Long userId) {
        return predictionRepository.findByMatchIdAndUserIdOrderByCreatedAtDesc(matchId, userId)
                .stream()
                .map(PredictionService::toMap)
                .toList();
    }

    public List<Map<String, Object>> getLeaderboard(String matchId) {
        List<PredictionEntity> all = predictionRepository.findByMatchIdOrderByCreatedAtDesc(matchId);
        Map<Long, LeaderAgg> aggMap = new LinkedHashMap<>();

        for (PredictionEntity p : all) {
            LeaderAgg agg = aggMap.computeIfAbsent(p.getUserId(), id -> new LeaderAgg(id, p.getUserName()));
            agg.totalPredictions++;
            if ("SCORED".equals(p.getStatus())) {
                agg.scoredPredictions++;
                agg.points += p.getPoints();
                if ("EXACT".equals(p.getOutcome())) agg.exactHits++;
                else if ("ADJACENT".equals(p.getOutcome())) agg.adjacentHits++;
            }
        }

        List<LeaderAgg> sorted = new ArrayList<>(aggMap.values());
        sorted.sort(Comparator
                .comparingInt((LeaderAgg a) -> -a.points)
                .thenComparingInt(a -> -a.exactHits)
                .thenComparing(a -> a.name.toLowerCase()));

        List<Map<String, Object>> board = new ArrayList<>();
        int rank = 1;
        for (LeaderAgg a : sorted) {
            double accuracy = a.scoredPredictions == 0 ? 0.0
                    : Math.round(((a.exactHits + a.adjacentHits) * 1000.0) / a.scoredPredictions) / 10.0;
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("rank", rank++);
            row.put("userId", a.userId);
            row.put("name", a.name);
            row.put("points", a.points);
            row.put("exactHits", a.exactHits);
            row.put("adjacentHits", a.adjacentHits);
            row.put("totalPredictions", a.totalPredictions);
            row.put("scoredPredictions", a.scoredPredictions);
            row.put("accuracy", accuracy);
            board.add(row);
        }
        return board;
    }

    public static Map<String, Object> toMap(PredictionEntity p) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", p.getId());
        m.put("matchId", p.getMatchId());
        m.put("cycle", p.getCycle());
        m.put("userId", p.getUserId());
        m.put("userName", p.getUserName());
        m.put("innings", p.getInnings());
        m.put("over", p.getOverNumber());
        m.put("bucket", p.getBucket());
        m.put("status", p.getStatus());
        m.put("actualRuns", p.getActualRuns());
        m.put("actualBucket", p.getActualBucket());
        m.put("points", p.getPoints());
        m.put("outcome", p.getOutcome());
        m.put("createdAt", p.getCreatedAt().toString());
        return m;
    }

    public record ScoringOutcome(int points, String label, String actualBucket) {}

    private static final class LeaderAgg {
        final Long userId;
        final String name;
        int points = 0;
        int exactHits = 0;
        int adjacentHits = 0;
        int totalPredictions = 0;
        int scoredPredictions = 0;

        LeaderAgg(Long userId, String name) {
            this.userId = userId;
            this.name = name;
        }
    }
}
