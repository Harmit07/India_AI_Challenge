package live.krikbuzz.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

import java.util.*;
import java.util.regex.Pattern;

/**
 * HTTP client for the Python FastAPI AI service (commentary, moderation, grounded Q&A, summaries).
 * Includes resilient local fallbacks so the match centre never breaks if the AI worker restarts.
 */
@Service
public class AiServiceClient {

    private static final Logger log = LoggerFactory.getLogger(AiServiceClient.class);
    private static final ParameterizedTypeReference<Map<String, Object>> MAP_TYPE =
            new ParameterizedTypeReference<>() {};

    private static final Pattern FALLBACK_ABUSE = Pattern.compile(
            "\\b(f+u+c+k+\\w*|s+h+i+t+\\w*|b+i+t+c+h+\\w*|a+s+s+h+o+l+e+\\w*|b+a+s+t+a+r+d+\\w*|idiot|moron|loser|stfu|kys|kill yourself|go die|madarchod|bhenchod|chutiya)\\b",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern FALLBACK_OOS = Pattern.compile(
            "\\b(weather|rain|forecast|temperature|how old|age|wife|married|salary|net worth|world cup|2011|2019|2023|betting|odds|who will win|predict)\\b",
            Pattern.CASE_INSENSITIVE
    );

    private final RestClient restClient;

    public AiServiceClient(RestClient aiRestClient) {
        this.restClient = aiRestClient;
    }

    public Map<String, Object> moderate(String text) {
        try {
            Map<String, Object> res = restClient.post()
                    .uri("/moderate")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("text", text == null ? "" : text))
                    .retrieve()
                    .body(MAP_TYPE);
            if (res != null && res.containsKey("allowed")) {
                return res;
            }
        } catch (Exception e) {
            log.debug("AI moderation unavailable, using local safety screen: {}", e.getMessage());
        }
        boolean blocked = text != null && FALLBACK_ABUSE.matcher(text).find();
        return Map.of(
                "allowed", !blocked,
                "flagged", blocked,
                "categories", blocked ? List.of("abuse") : List.of(),
                "reason", blocked ? "Message blocked by moderation filter (abusive language detected)." : "Allowed",
                "source", "local_fallback"
        );
    }

    public Map<String, Object> generateCommentary(Map<String, Object> ballPayload) {
        try {
            Map<String, Object> res = restClient.post()
                    .uri("/commentary")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("ball", ballPayload))
                    .retrieve()
                    .body(MAP_TYPE);
            if (res != null && res.get("commentary") instanceof String s && !s.isBlank()) {
                return res;
            }
        } catch (Exception e) {
            log.debug("AI commentary unavailable, keeping instant commentary: {}", e.getMessage());
        }
        return Map.of(
                "commentary", String.valueOf(ballPayload.getOrDefault("commentary", "")),
                "source", "local_fallback"
        );
    }

    public Map<String, Object> ask(String question, Map<String, Object> matchContext) {
        try {
            Map<String, Object> res = restClient.post()
                    .uri("/ask")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("question", question, "matchContext", matchContext))
                    .retrieve()
                    .body(MAP_TYPE);
            if (res != null && res.get("answer") instanceof String) {
                return res;
            }
        } catch (Exception e) {
            log.debug("AI Q&A unavailable, using local grounded stats engine: {}", e.getMessage());
        }
        return localGroundedFallbackAsk(question, matchContext);
    }

    public Map<String, Object> summarizeInnings(Map<String, Object> inningsContext) {
        try {
            Map<String, Object> res = restClient.post()
                    .uri("/summary")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("inningsContext", inningsContext))
                    .retrieve()
                    .body(MAP_TYPE);
            if (res != null && res.containsKey("highlights")) {
                return res;
            }
        } catch (Exception e) {
            log.debug("AI summary unavailable, using local grounded summary: {}", e.getMessage());
        }
        int innings = ((Number) inningsContext.getOrDefault("innings", 1)).intValue();
        String team = String.valueOf(inningsContext.getOrDefault("battingTeam", "Team"));
        int runs = ((Number) inningsContext.getOrDefault("runs", 0)).intValue();
        int wickets = ((Number) inningsContext.getOrDefault("wickets", 0)).intValue();
        String overs = String.valueOf(inningsContext.getOrDefault("overs", "0.0"));
        double rr = ((Number) inningsContext.getOrDefault("runRate", 0.0)).doubleValue();
        int extras = ((Number) inningsContext.getOrDefault("extras", 0)).intValue();
        return Map.of(
                "title", String.format("Innings %d Wrap: %s %d/%d (%s ov)", innings, team, runs, wickets, overs),
                "highlights", List.of(
                        String.format("%s posted %d/%d in %s overs.", team, runs, wickets, overs),
                        String.format("Overall run rate stood at %.2f.", rr),
                        String.format("Extras conceded: %d.", extras)
                ),
                "source", "local_fallback"
        );
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> localGroundedFallbackAsk(String question, Map<String, Object> ctx) {
        String q = question == null ? "" : question.toLowerCase();
        if (FALLBACK_OOS.matcher(q).find()) {
            return Map.of(
                    "answer", "I can only answer questions using the live stored match data (score, batters, bowlers, run rate, target, and ball-by-ball events).",
                    "grounded", true,
                    "refused", true,
                    "sources", List.of("match_guardrail"),
                    "source", "local_fallback"
            );
        }
        Map<String, Object> sc = (Map<String, Object>) ctx.getOrDefault("scorecard", Map.of());
        if (q.contains("top scor") || q.contains("most run") || q.contains("highest scor")) {
            List<Map<String, Object>> batting = (List<Map<String, Object>>) ctx.getOrDefault("batting", List.of());
            return batting.stream()
                    .max(Comparator.comparingInt(b -> ((Number) b.getOrDefault("runs", 0)).intValue()))
                    .map(b -> Map.<String, Object>of(
                            "answer", String.format("%s is the top scorer with %s runs off %s balls.",
                                    b.get("name"), b.get("runs"), b.get("balls")),
                            "grounded", true,
                            "refused", false,
                            "sources", List.of("batting_scorecard"),
                            "source", "local_fallback"
                    ))
                    .orElse(Map.of(
                            "answer", "No batting data recorded yet.",
                            "grounded", true,
                            "refused", false,
                            "sources", List.of("scorecard"),
                            "source", "local_fallback"
                    ));
        }
        return Map.of(
                "answer", String.format("%s are %s/%s in %s overs (run rate %s).",
                        sc.getOrDefault("battingTeam", "Team"),
                        sc.getOrDefault("runs", 0),
                        sc.getOrDefault("wickets", 0),
                        sc.getOrDefault("overs", "0.0"),
                        sc.getOrDefault("runRate", 0.0)),
                "grounded", true,
                "refused", false,
                "sources", List.of("scorecard"),
                "source", "local_fallback"
        );
    }
}
