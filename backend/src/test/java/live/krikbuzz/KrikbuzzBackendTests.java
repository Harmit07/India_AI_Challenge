package live.krikbuzz;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import live.krikbuzz.model.BallEntity;
import live.krikbuzz.model.MatchEntity;
import live.krikbuzz.service.PredictionService;
import live.krikbuzz.service.ScorecardService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
class KrikbuzzBackendTests {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private ScorecardService scorecardService;

    @Test
    void healthEndpointReturnsOk() throws Exception {
        mockMvc.perform(get("/api/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ok"));
    }

    @Test
    void scorecardCountsLegalBallsAndRunRateCorrectly() {
        MatchEntity match = new MatchEntity();
        match.setId("t");
        match.setTeamA("India");
        match.setTeamB("Australia");
        match.setOversPerInnings(5);

        BallEntity b1 = makeBall(1, 1, 1, "NONE", 4, 0, true, false);
        BallEntity b2 = makeBall(2, 1, 1, "WIDE", 0, 1, false, false); // illegal!
        BallEntity b3 = makeBall(3, 1, 1, "NO_BALL", 1, 1, false, false); // illegal!
        BallEntity b4 = makeBall(4, 1, 1, "NONE", 0, 0, true, true); // wicket!
        BallEntity b5 = makeBall(5, 1, 1, "NONE", 6, 0, true, false);

        Map<String, Object> sc = scorecardService.buildInningsSummary(match, List.of(b1, b2, b3, b4, b5), 1, null);
        assertThat(sc.get("runs")).isEqualTo(13); // 4 + 1 + 2 + 0 + 6
        assertThat(sc.get("wickets")).isEqualTo(1);
        assertThat(sc.get("legalBalls")).isEqualTo(3); // wides & no-balls excluded
        assertThat(sc.get("overs")).isEqualTo("0.3");
        assertThat(sc.get("extras")).isEqualTo(2);
        assertThat(sc.get("runRate")).isEqualTo(26.0); // 13 * 6 / 3
    }

    @Test
    void predictionScoringAwardsExactAdjacentAndMiss() {
        assertThat(PredictionService.scoreBucket("0-5", 4).points()).isEqualTo(10);
        assertThat(PredictionService.scoreBucket("0-5", 4).label()).isEqualTo("EXACT");
        assertThat(PredictionService.scoreBucket("0-5", 8).points()).isEqualTo(3);
        assertThat(PredictionService.scoreBucket("0-5", 8).label()).isEqualTo("ADJACENT");
        assertThat(PredictionService.scoreBucket("0-5", 14).points()).isEqualTo(0);
        assertThat(PredictionService.scoreBucket("0-5", 14).label()).isEqualTo("MISS");
        assertThat(PredictionService.scoreBucket("11+", 11).points()).isEqualTo(10);
        assertThat(PredictionService.scoreBucket("6-10", 12).points()).isEqualTo(3);
    }

    @Test
    void fullAuthRolesPredictionsChatAndSimulateContract() throws Exception {
        // 1. Signup as fan (always role=fan)
        String fanEmail = "testfan" + System.nanoTime() + "@krikbuzz.live";
        MvcResult signupRes = mockMvc.perform(post("/api/auth/signup")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", fanEmail,
                                "password", "Secret123",
                                "name", "Test Fan"
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.user.role").value("fan"))
                .andExpect(jsonPath("$.token").isNotEmpty())
                .andReturn();
        String fanToken = objectMapper.readTree(signupRes.getResponse().getContentAsString()).get("token").asText();

        // 2. Login as seeded admin
        MvcResult adminLogin = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", "admin@krikbuzz.live",
                                "password", "Admin@123"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.user.role").value("admin"))
                .andReturn();
        String adminToken = objectMapper.readTree(adminLogin.getResponse().getContentAsString()).get("token").asText();

        // 3. RBAC: Unauthenticated & fan CANNOT call /simulate
        mockMvc.perform(post("/api/matches/demo/simulate"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/matches/demo/simulate")
                        .header("Authorization", "Bearer " + fanToken))
                .andExpect(status().isForbidden());

        // 4. Prediction: submit for over 2, reject duplicate
        mockMvc.perform(post("/api/matches/demo/predictions")
                        .header("Authorization", "Bearer " + fanToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "innings", 1,
                                "over", 2,
                                "bucket", "6-10"
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.prediction.bucket").value("6-10"));

        mockMvc.perform(post("/api/matches/demo/predictions")
                        .header("Authorization", "Bearer " + fanToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "innings", 1,
                                "over", 2,
                                "bucket", "11+"
                        ))))
                .andExpect(status().isConflict());

        // 5. Admin simulates 1 ball -> ball appears in GET /balls?since=0 and locks over 1
        MvcResult simRes = mockMvc.perform(post("/api/matches/demo/simulate")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"step\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.ball.type").value("ball"))
                .andReturn();
        JsonNode simBall = objectMapper.readTree(simRes.getResponse().getContentAsString()).get("ball");
        long firstSeq = simBall.get("seq").asLong();

        mockMvc.perform(get("/api/matches/demo/balls").param("since", String.valueOf(firstSeq - 1)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.balls[0].seq").value(firstSeq));

        // Over 1 is now started -> predicting over 1 must be rejected with 409 Conflict!
        mockMvc.perform(post("/api/matches/demo/predictions")
                        .header("Authorization", "Bearer " + fanToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "innings", 1,
                                "over", 1,
                                "bucket", "0-5"
                        ))))
                .andExpect(status().isConflict());

        // 6. Chat moderation blocks abuse with HTTP 422
        mockMvc.perform(post("/api/matches/demo/chat")
                        .header("Authorization", "Bearer " + fanToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"text\":\"you are an idiot\"}"))
                .andExpect(status().isUnprocessableEntity());

        // 7. Chat rate limit: 5 messages succeed, 6th gets HTTP 429
        for (int i = 1; i <= 4; i++) {
            mockMvc.perform(post("/api/matches/demo/chat")
                            .header("Authorization", "Bearer " + fanToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"text\":\"Great shot #" + i + "!\"}"))
                    .andExpect(status().isCreated());
        }
        // Note: the moderated message already consumed 1 slot in the sliding window -> 6th call hits 429
        mockMvc.perform(post("/api/matches/demo/chat")
                        .header("Authorization", "Bearer " + fanToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"text\":\"Another cheer!\"}"))
                .andExpect(status().isTooManyRequests());

        // 8. Ask the match returns grounded JSON answer
        mockMvc.perform(post("/api/matches/demo/ask")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"question\":\"Who is the top scorer?\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.answer").isNotEmpty());

        // 9. Leaderboard endpoint works
        mockMvc.perform(get("/api/matches/demo/leaderboard"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.leaderboard").isArray());
    }

    private BallEntity makeBall(long seq, int innings, int over, String extraType,
                                int runsOffBat, int extras, boolean legal, boolean wicket) {
        BallEntity b = new BallEntity();
        b.setMatchId("t");
        b.setSeq(seq);
        b.setInnings(innings);
        b.setOverNumber(over);
        b.setOverLabel((over - 1) + ".1");
        b.setBattingTeam("India");
        b.setBowlingTeam("Australia");
        b.setBatter("V. Kohli");
        b.setNonStriker("R. Sharma");
        b.setBowler("M. Starc");
        b.setExtraType(extraType);
        b.setRunsOffBat(runsOffBat);
        b.setExtras(extras);
        b.setTotalRuns(runsOffBat + extras);
        b.setLegal(legal);
        b.setWicket(wicket);
        b.setWicketType(wicket ? "caught" : null);
        b.setDismissedBatter(wicket ? "V. Kohli" : null);
        b.setBadge(wicket ? "W" : String.valueOf(runsOffBat + extras));
        b.setCommentary("test");
        return b;
    }
}
