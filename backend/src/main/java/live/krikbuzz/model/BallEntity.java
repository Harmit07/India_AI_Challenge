package live.krikbuzz.model;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "balls",
        uniqueConstraints = {
                @UniqueConstraint(name = "uk_balls_match_seq", columnNames = {"match_id", "seq"})
        },
        indexes = {
                @Index(name = "idx_balls_match_cycle_innings", columnList = "match_id, cycle, innings, seq"),
                @Index(name = "idx_balls_match_seq", columnList = "match_id, seq")
        })
public class BallEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "match_id", nullable = false, length = 64)
    private String matchId;

    @Column(nullable = false)
    private long seq;

    @Column(nullable = false)
    private int cycle = 1;

    @Column(nullable = false)
    private int innings = 1;

    /** 1-indexed over number (1..oversPerInnings). */
    @Column(name = "over_number", nullable = false)
    private int overNumber;

    /** 1..6 for legal balls; 0 or current legal count for extras. */
    @Column(nullable = false)
    private int ballInOver;

    @Column(nullable = false, length = 12)
    private String overLabel; // e.g., "0.1" .. "0.6"

    @Column(nullable = false, length = 80)
    private String battingTeam;

    @Column(nullable = false, length = 80)
    private String bowlingTeam;

    @Column(nullable = false, length = 80)
    private String batter;

    @Column(nullable = false, length = 80)
    private String nonStriker;

    @Column(nullable = false, length = 80)
    private String bowler;

    @Column(nullable = false)
    private int runsOffBat;

    @Column(nullable = false)
    private int extras;

    @Column(nullable = false, length = 16)
    private String extraType = "NONE"; // NONE, WIDE, NO_BALL, BYE, LEG_BYE

    @Column(nullable = false)
    private int totalRuns;

    @Column(nullable = false)
    private boolean legal = true;

    @Column(nullable = false)
    private boolean wicket = false;

    @Column(length = 32)
    private String wicketType;

    @Column(length = 80)
    private String dismissedBatter;

    @Column(nullable = false, length = 12)
    private String badge; // "0", "1", "4", "6", "W", "Wd", "Nb", "1lb"

    @Column(nullable = false, length = 500)
    private String commentary;

    @Column(nullable = false, length = 24)
    private String commentarySource = "instant"; // instant, deterministic, llm:*

    @Column(nullable = false)
    private int scoreRunsSnapshot;

    @Column(nullable = false)
    private int scoreWicketsSnapshot;

    @Column(nullable = false)
    private int legalBallsSnapshot;

    @Column(nullable = false)
    private double runRateSnapshot;

    @Column(nullable = false)
    private Instant timestamp = Instant.now();

    public BallEntity() {}

    public Long getId() { return id; }
    public String getMatchId() { return matchId; }
    public void setMatchId(String matchId) { this.matchId = matchId; }
    public long getSeq() { return seq; }
    public void setSeq(long seq) { this.seq = seq; }
    public int getCycle() { return cycle; }
    public void setCycle(int cycle) { this.cycle = cycle; }
    public int getInnings() { return innings; }
    public void setInnings(int innings) { this.innings = innings; }
    public int getOverNumber() { return overNumber; }
    public void setOverNumber(int overNumber) { this.overNumber = overNumber; }
    public int getBallInOver() { return ballInOver; }
    public void setBallInOver(int ballInOver) { this.ballInOver = ballInOver; }
    public String getOverLabel() { return overLabel; }
    public void setOverLabel(String overLabel) { this.overLabel = overLabel; }
    public String getBattingTeam() { return battingTeam; }
    public void setBattingTeam(String battingTeam) { this.battingTeam = battingTeam; }
    public String getBowlingTeam() { return bowlingTeam; }
    public void setBowlingTeam(String bowlingTeam) { this.bowlingTeam = bowlingTeam; }
    public String getBatter() { return batter; }
    public void setBatter(String batter) { this.batter = batter; }
    public String getNonStriker() { return nonStriker; }
    public void setNonStriker(String nonStriker) { this.nonStriker = nonStriker; }
    public String getBowler() { return bowler; }
    public void setBowler(String bowler) { this.bowler = bowler; }
    public int getRunsOffBat() { return runsOffBat; }
    public void setRunsOffBat(int runsOffBat) { this.runsOffBat = runsOffBat; }
    public int getExtras() { return extras; }
    public void setExtras(int extras) { this.extras = extras; }
    public String getExtraType() { return extraType; }
    public void setExtraType(String extraType) { this.extraType = extraType; }
    public int getTotalRuns() { return totalRuns; }
    public void setTotalRuns(int totalRuns) { this.totalRuns = totalRuns; }
    public boolean isLegal() { return legal; }
    public void setLegal(boolean legal) { this.legal = legal; }
    public boolean isWicket() { return wicket; }
    public void setWicket(boolean wicket) { this.wicket = wicket; }
    public String getWicketType() { return wicketType; }
    public void setWicketType(String wicketType) { this.wicketType = wicketType; }
    public String getDismissedBatter() { return dismissedBatter; }
    public void setDismissedBatter(String dismissedBatter) { this.dismissedBatter = dismissedBatter; }
    public String getBadge() { return badge; }
    public void setBadge(String badge) { this.badge = badge; }
    public String getCommentary() { return commentary; }
    public void setCommentary(String commentary) { this.commentary = commentary; }
    public String getCommentarySource() { return commentarySource; }
    public void setCommentarySource(String commentarySource) { this.commentarySource = commentarySource; }
    public int getScoreRunsSnapshot() { return scoreRunsSnapshot; }
    public void setScoreRunsSnapshot(int scoreRunsSnapshot) { this.scoreRunsSnapshot = scoreRunsSnapshot; }
    public int getScoreWicketsSnapshot() { return scoreWicketsSnapshot; }
    public void setScoreWicketsSnapshot(int scoreWicketsSnapshot) { this.scoreWicketsSnapshot = scoreWicketsSnapshot; }
    public int getLegalBallsSnapshot() { return legalBallsSnapshot; }
    public void setLegalBallsSnapshot(int legalBallsSnapshot) { this.legalBallsSnapshot = legalBallsSnapshot; }
    public double getRunRateSnapshot() { return runRateSnapshot; }
    public void setRunRateSnapshot(double runRateSnapshot) { this.runRateSnapshot = runRateSnapshot; }
    public Instant getTimestamp() { return timestamp; }
    public void setTimestamp(Instant timestamp) { this.timestamp = timestamp; }
}
