package live.krikbuzz.model;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "predictions",
        uniqueConstraints = {
                @UniqueConstraint(
                        name = "uk_prediction_unique_fan_over",
                        columnNames = {"match_id", "cycle", "user_id", "innings", "over_number"}
                )
        },
        indexes = {
                @Index(name = "idx_predictions_scoring", columnList = "match_id, cycle, innings, over_number, status"),
                @Index(name = "idx_predictions_match_user", columnList = "match_id, user_id")
        })
public class PredictionEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "match_id", nullable = false, length = 64)
    private String matchId;

    @Column(nullable = false)
    private int cycle = 1;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(nullable = false, length = 120)
    private String userName;

    @Column(nullable = false)
    private int innings;

    @Column(name = "over_number", nullable = false)
    private int overNumber;

    @Column(nullable = false, length = 8)
    private String bucket; // "0-5", "6-10", "11+"

    @Column(nullable = false, length = 16)
    private String status = "PENDING"; // PENDING, SCORED

    private Integer actualRuns;

    @Column(length = 8)
    private String actualBucket;

    @Column(nullable = false)
    private int points = 0;

    @Column(length = 16)
    private String outcome; // EXACT, ADJACENT, MISS

    @Column(nullable = false)
    private Instant createdAt = Instant.now();

    private Instant scoredAt;

    public PredictionEntity() {}

    public Long getId() { return id; }
    public String getMatchId() { return matchId; }
    public void setMatchId(String matchId) { this.matchId = matchId; }
    public int getCycle() { return cycle; }
    public void setCycle(int cycle) { this.cycle = cycle; }
    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }
    public String getUserName() { return userName; }
    public void setUserName(String userName) { this.userName = userName; }
    public int getInnings() { return innings; }
    public void setInnings(int innings) { this.innings = innings; }
    public int getOverNumber() { return overNumber; }
    public void setOverNumber(int overNumber) { this.overNumber = overNumber; }
    public String getBucket() { return bucket; }
    public void setBucket(String bucket) { this.bucket = bucket; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public Integer getActualRuns() { return actualRuns; }
    public void setActualRuns(Integer actualRuns) { this.actualRuns = actualRuns; }
    public String getActualBucket() { return actualBucket; }
    public void setActualBucket(String actualBucket) { this.actualBucket = actualBucket; }
    public int getPoints() { return points; }
    public void setPoints(int points) { this.points = points; }
    public String getOutcome() { return outcome; }
    public void setOutcome(String outcome) { this.outcome = outcome; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getScoredAt() { return scoredAt; }
    public void setScoredAt(Instant scoredAt) { this.scoredAt = scoredAt; }
}
