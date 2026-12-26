package live.krikbuzz.model;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "matches")
public class MatchEntity {

    @Id
    @Column(length = 64)
    private String id;

    @Column(nullable = false, length = 160)
    private String title;

    @Column(nullable = false, length = 80)
    private String teamA;

    @Column(nullable = false, length = 12)
    private String teamAShort;

    @Column(nullable = false, length = 80)
    private String teamB;

    @Column(nullable = false, length = 12)
    private String teamBShort;

    @Column(nullable = false, length = 140)
    private String venue;

    @Column(nullable = false, length = 32)
    private String format;

    @Column(nullable = false)
    private int oversPerInnings = 5;

    @Column(nullable = false, length = 24)
    private String status = "LIVE"; // LIVE, INNINGS_BREAK, COMPLETED

    @Column(nullable = false)
    private int currentInnings = 1;

    @Column(nullable = false)
    private int currentCycle = 1;

    @Column(nullable = false)
    private long currentSeq = 0L;

    @Column(nullable = false)
    private boolean simulatorRunning = true;

    @Column(nullable = false)
    private Instant createdAt = Instant.now();

    @Column(nullable = false)
    private Instant updatedAt = Instant.now();

    public MatchEntity() {}

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public String getTeamA() { return teamA; }
    public void setTeamA(String teamA) { this.teamA = teamA; }
    public String getTeamAShort() { return teamAShort; }
    public void setTeamAShort(String teamAShort) { this.teamAShort = teamAShort; }
    public String getTeamB() { return teamB; }
    public void setTeamB(String teamB) { this.teamB = teamB; }
    public String getTeamBShort() { return teamBShort; }
    public void setTeamBShort(String teamBShort) { this.teamBShort = teamBShort; }
    public String getVenue() { return venue; }
    public void setVenue(String venue) { this.venue = venue; }
    public String getFormat() { return format; }
    public void setFormat(String format) { this.format = format; }
    public int getOversPerInnings() { return oversPerInnings; }
    public void setOversPerInnings(int oversPerInnings) { this.oversPerInnings = oversPerInnings; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public int getCurrentInnings() { return currentInnings; }
    public void setCurrentInnings(int currentInnings) { this.currentInnings = currentInnings; }
    public int getCurrentCycle() { return currentCycle; }
    public void setCurrentCycle(int currentCycle) { this.currentCycle = currentCycle; }
    public long getCurrentSeq() { return currentSeq; }
    public void setCurrentSeq(long currentSeq) { this.currentSeq = currentSeq; }
    public boolean isSimulatorRunning() { return simulatorRunning; }
    public void setSimulatorRunning(boolean simulatorRunning) { this.simulatorRunning = simulatorRunning; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
