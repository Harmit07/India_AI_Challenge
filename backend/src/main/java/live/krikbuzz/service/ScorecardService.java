package live.krikbuzz.service;

import live.krikbuzz.model.BallEntity;
import live.krikbuzz.model.MatchEntity;
import org.springframework.stereotype.Service;

import java.util.*;

/**
 * Computes exact, ball-accurate scorecards and grounded AI context purely from
 * persisted BallEntity records (single source of truth — zero drift).
 */
@Service
public class ScorecardService {

    public static String formatOvers(int legalBalls) {
        return (legalBalls / 6) + "." + (legalBalls % 6);
    }

    public static double round2(double value) {
        return Math.round(value * 100.0) / 100.0;
    }

    public static double round1(double value) {
        return Math.round(value * 10.0) / 10.0;
    }

    public Map<String, Object> buildInningsSummary(MatchEntity match, List<BallEntity> inningsBalls, int innings, Integer target) {
        int runs = 0;
        int wickets = 0;
        int legalBalls = 0;
        int extrasTotal = 0;
        int wides = 0, noBalls = 0, byes = 0, legByes = 0;

        String battingTeam = innings == 1 ? match.getTeamA() : match.getTeamB();
        String bowlingTeam = innings == 1 ? match.getTeamB() : match.getTeamA();

        Map<String, BatterRow> batters = new LinkedHashMap<>();
        Map<String, BowlerRow> bowlers = new LinkedHashMap<>();
        List<Map<String, Object>> fow = new ArrayList<>();

        String striker = null;
        String nonStriker = null;
        String currentBowler = null;

        for (BallEntity b : inningsBalls) {
            battingTeam = b.getBattingTeam();
            bowlingTeam = b.getBowlingTeam();
            runs += b.getTotalRuns();
            extrasTotal += b.getExtras();

            switch (b.getExtraType()) {
                case "WIDE" -> wides += b.getExtras();
                case "NO_BALL" -> noBalls += b.getExtras();
                case "BYE" -> byes += b.getExtras();
                case "LEG_BYE" -> legByes += b.getExtras();
                default -> {}
            }

            if (b.isLegal()) {
                legalBalls++;
            }

            BatterRow bat = batters.computeIfAbsent(b.getBatter(), BatterRow::new);
            BatterRow ns = batters.computeIfAbsent(b.getNonStriker(), BatterRow::new);
            if (!"WIDE".equals(b.getExtraType())) {
                bat.balls++;
            }
            bat.runs += b.getRunsOffBat();
            if (b.getRunsOffBat() == 4) bat.fours++;
            if (b.getRunsOffBat() == 6) bat.sixes++;

            BowlerRow bowl = bowlers.computeIfAbsent(b.getBowler(), BowlerRow::new);
            // Byes and leg-byes are not charged against the bowler
            if (!"BYE".equals(b.getExtraType()) && !"LEG_BYE".equals(b.getExtraType())) {
                bowl.runs += b.getTotalRuns();
            }
            if (b.isLegal()) {
                bowl.legalBalls++;
            }

            if (b.isWicket()) {
                wickets++;
                String dismissed = b.getDismissedBatter() != null ? b.getDismissedBatter() : b.getBatter();
                BatterRow outRow = batters.computeIfAbsent(dismissed, BatterRow::new);
                outRow.out = true;
                outRow.dismissal = b.getWicketType() != null ? b.getWicketType() : "out";
                if (!"RUN_OUT".equalsIgnoreCase(b.getWicketType())) {
                    bowl.wickets++;
                }
                Map<String, Object> w = new LinkedHashMap<>();
                w.put("wicketNumber", wickets);
                w.put("score", runs);
                w.put("batter", dismissed);
                w.put("overLabel", b.getOverLabel());
                w.put("type", outRow.dismissal);
                fow.add(w);
            }

            striker = b.getBatter();
            nonStriker = b.getNonStriker();
            currentBowler = b.getBowler();
        }

        double runRate = legalBalls == 0 ? 0.0 : round2((runs * 6.0) / legalBalls);
        int totalInningsBalls = match.getOversPerInnings() * 6;
        int ballsRemaining = Math.max(0, totalInningsBalls - legalBalls);
        Double rrr = null;
        Integer runsNeeded = null;
        if (target != null) {
            runsNeeded = Math.max(0, target - runs);
            rrr = ballsRemaining == 0 ? (runsNeeded == 0 ? 0.0 : 99.99) : round2((runsNeeded * 6.0) / ballsRemaining);
        }

        List<Map<String, Object>> battingList = batters.values().stream().map(BatterRow::toMap).toList();
        List<Map<String, Object>> bowlingList = bowlers.values().stream().map(BowlerRow::toMap).toList();

        // Current over balls (balls matching current active over)
        int currentOverNum = legalBalls / 6 + 1;
        if (!inningsBalls.isEmpty()) {
            BallEntity last = inningsBalls.get(inningsBalls.size() - 1);
            if (last.getLegalBallsSnapshot() % 6 == 0 && last.isLegal()) {
                currentOverNum = last.getOverNumber();
            } else {
                currentOverNum = last.getOverNumber();
            }
        }
        final int activeOver = currentOverNum;
        List<Map<String, Object>> thisOver = inningsBalls.stream()
                .filter(b -> b.getOverNumber() == activeOver)
                .map(b -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("seq", b.getSeq());
                    item.put("overLabel", b.getOverLabel());
                    item.put("badge", b.getBadge());
                    item.put("totalRuns", b.getTotalRuns());
                    item.put("isWicket", b.isWicket());
                    item.put("isLegal", b.isLegal());
                    return item;
                }).toList();

        int thisOverRuns = inningsBalls.stream()
                .filter(b -> b.getOverNumber() == activeOver)
                .mapToInt(BallEntity::getTotalRuns)
                .sum();

        Map<String, Object> sc = new LinkedHashMap<>();
        sc.put("innings", innings);
        sc.put("battingTeam", battingTeam);
        sc.put("bowlingTeam", bowlingTeam);
        sc.put("runs", runs);
        sc.put("wickets", wickets);
        sc.put("legalBalls", legalBalls);
        sc.put("overs", formatOvers(legalBalls));
        sc.put("oversDecimal", round2(legalBalls / 6.0));
        sc.put("runRate", runRate);
        sc.put("target", target);
        sc.put("requiredRunRate", rrr);
        sc.put("runsNeeded", runsNeeded);
        sc.put("ballsRemaining", ballsRemaining);
        sc.put("extras", extrasTotal);
        sc.put("extrasBreakdown", Map.of(
                "wides", wides,
                "noBalls", noBalls,
                "byes", byes,
                "legByes", legByes
        ));
        sc.put("striker", striker);
        sc.put("nonStriker", nonStriker);
        sc.put("bowler", currentBowler);
        sc.put("currentOver", activeOver);
        sc.put("thisOverRuns", thisOverRuns);
        sc.put("thisOver", thisOver);
        sc.put("batting", battingList);
        sc.put("bowling", bowlingList);
        sc.put("fallOfWickets", fow);
        return sc;
    }

    public Map<String, Object> buildFullMatchView(MatchEntity match, List<BallEntity> cycleBalls) {
        List<BallEntity> inn1 = cycleBalls.stream().filter(b -> b.getInnings() == 1).toList();
        List<BallEntity> inn2 = cycleBalls.stream().filter(b -> b.getInnings() == 2).toList();

        Map<String, Object> sc1 = buildInningsSummary(match, inn1, 1, null);
        Integer target = null;
        if (match.getCurrentInnings() >= 2 || !inn2.isEmpty()) {
            target = ((Number) sc1.get("runs")).intValue() + 1;
        }
        Map<String, Object> sc2 = buildInningsSummary(match, inn2, 2, target);

        Map<String, Object> current = match.getCurrentInnings() == 2 ? sc2 : sc1;

        List<Map<String, Object>> inningsList = new ArrayList<>();
        inningsList.add(sc1);
        if (match.getCurrentInnings() >= 2 || !inn2.isEmpty()) {
            inningsList.add(sc2);
        }

        // Next predictable over (first over that has NOT started yet)
        int nextOver = computeNextOpenOver(cycleBalls, match.getCurrentInnings(), match.getOversPerInnings());

        Map<String, Object> view = new LinkedHashMap<>();
        view.put("id", match.getId());
        view.put("title", match.getTitle());
        view.put("teamA", match.getTeamA());
        view.put("teamAShort", match.getTeamAShort());
        view.put("teamB", match.getTeamB());
        view.put("teamBShort", match.getTeamBShort());
        view.put("venue", match.getVenue());
        view.put("format", match.getFormat());
        view.put("oversPerInnings", match.getOversPerInnings());
        view.put("status", match.getStatus());
        view.put("currentInnings", match.getCurrentInnings());
        view.put("currentCycle", match.getCurrentCycle());
        view.put("currentSeq", match.getCurrentSeq());
        view.put("simulatorRunning", match.isSimulatorRunning());
        view.put("scorecard", current);
        view.put("inningsScorecards", inningsList);
        view.put("nextOpenOver", nextOver);
        return view;
    }

    public int computeNextOpenOver(List<BallEntity> cycleBalls, int currentInnings, int oversPerInnings) {
        int maxStartedOver = 0;
        for (BallEntity b : cycleBalls) {
            if (b.getInnings() == currentInnings && b.getOverNumber() > maxStartedOver) {
                maxStartedOver = b.getOverNumber();
            }
        }
        return Math.min(oversPerInnings, maxStartedOver + 1);
    }

    /**
     * Builds the compact, exact grounded JSON context fed into Python AI /ask.
     */
    public Map<String, Object> buildAiContext(MatchEntity match, List<BallEntity> cycleBalls) {
        Map<String, Object> full = buildFullMatchView(match, cycleBalls);
        @SuppressWarnings("unchecked")
        Map<String, Object> current = (Map<String, Object>) full.get("scorecard");

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> allInnings = (List<Map<String, Object>>) full.get("inningsScorecards");
        List<Map<String, Object>> previous = new ArrayList<>();
        if (match.getCurrentInnings() == 2 && !allInnings.isEmpty()) {
            previous.add(allInnings.get(0));
        }

        List<BallEntity> recentSlice = cycleBalls.size() > 12
                ? cycleBalls.subList(cycleBalls.size() - 12, cycleBalls.size())
                : cycleBalls;
        List<Map<String, Object>> recent = recentSlice.stream().map(b -> {
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("seq", b.getSeq());
            r.put("innings", b.getInnings());
            r.put("overLabel", b.getOverLabel());
            r.put("batter", b.getBatter());
            r.put("bowler", b.getBowler());
            r.put("totalRuns", b.getTotalRuns());
            r.put("label", b.getBadge());
            r.put("isWicket", b.isWicket());
            r.put("commentary", b.getCommentary());
            return r;
        }).toList();

        Map<String, Object> ctx = new LinkedHashMap<>();
        ctx.put("matchId", match.getId());
        ctx.put("title", match.getTitle());
        ctx.put("teamA", match.getTeamA());
        ctx.put("teamB", match.getTeamB());
        ctx.put("venue", match.getVenue());
        ctx.put("oversPerInnings", match.getOversPerInnings());
        ctx.put("currentInnings", match.getCurrentInnings());
        ctx.put("status", match.getStatus());
        ctx.put("scorecard", current);
        ctx.put("batting", current.get("batting"));
        ctx.put("bowling", current.get("bowling"));
        ctx.put("fallOfWickets", current.get("fallOfWickets"));
        ctx.put("recentBalls", recent);
        ctx.put("previousInnings", previous);
        return ctx;
    }

    private static final class BatterRow {
        final String name;
        int runs = 0;
        int balls = 0;
        int fours = 0;
        int sixes = 0;
        boolean out = false;
        String dismissal = "";

        BatterRow(String name) { this.name = name; }

        Map<String, Object> toMap() {
            double sr = balls == 0 ? 0.0 : round1((runs * 100.0) / balls);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("name", name);
            m.put("runs", runs);
            m.put("balls", balls);
            m.put("fours", fours);
            m.put("sixes", sixes);
            m.put("strikeRate", sr);
            m.put("out", out);
            m.put("dismissal", dismissal);
            return m;
        }
    }

    private static final class BowlerRow {
        final String name;
        int legalBalls = 0;
        int runs = 0;
        int wickets = 0;

        BowlerRow(String name) { this.name = name; }

        Map<String, Object> toMap() {
            double econ = legalBalls == 0 ? 0.0 : round2((runs * 6.0) / legalBalls);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("name", name);
            m.put("legalBalls", legalBalls);
            m.put("overs", formatOvers(legalBalls));
            m.put("runs", runs);
            m.put("wickets", wickets);
            m.put("economy", econ);
            return m;
        }
    }
}
