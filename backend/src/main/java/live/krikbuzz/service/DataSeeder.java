package live.krikbuzz.service;

import live.krikbuzz.model.MatchEntity;
import live.krikbuzz.model.UserEntity;
import live.krikbuzz.repository.MatchRepository;
import live.krikbuzz.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import java.time.Instant;

/**
 * Seeds default admin/fan accounts and the always-live "demo" match idempotently on startup.
 */
@Component
public class DataSeeder implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(DataSeeder.class);

    private final UserRepository userRepository;
    private final MatchRepository matchRepository;
    private final PasswordEncoder passwordEncoder;
    private final String adminEmail;
    private final String adminPassword;
    private final String adminName;
    private final String fanEmail;
    private final String fanPassword;
    private final String fanName;
    private final int oversPerInnings;

    public DataSeeder(
            UserRepository userRepository,
            MatchRepository matchRepository,
            PasswordEncoder passwordEncoder,
            @Value("${app.seed.admin-email}") String adminEmail,
            @Value("${app.seed.admin-password}") String adminPassword,
            @Value("${app.seed.admin-name}") String adminName,
            @Value("${app.seed.fan-email}") String fanEmail,
            @Value("${app.seed.fan-password}") String fanPassword,
            @Value("${app.seed.fan-name}") String fanName,
            @Value("${app.simulator.overs-per-innings:5}") int oversPerInnings) {
        this.userRepository = userRepository;
        this.matchRepository = matchRepository;
        this.passwordEncoder = passwordEncoder;
        this.adminEmail = adminEmail;
        this.adminPassword = adminPassword;
        this.adminName = adminName;
        this.fanEmail = fanEmail;
        this.fanPassword = fanPassword;
        this.fanName = fanName;
        this.oversPerInnings = oversPerInnings;
    }

    @Override
    public void run(String... args) {
        if (!userRepository.existsByEmailIgnoreCase(adminEmail)) {
            userRepository.save(new UserEntity(adminEmail, passwordEncoder.encode(adminPassword), adminName, "admin"));
            log.info("Seeded admin user: {}", adminEmail);
        }
        if (!userRepository.existsByEmailIgnoreCase(fanEmail)) {
            userRepository.save(new UserEntity(fanEmail, passwordEncoder.encode(fanPassword), fanName, "fan"));
            log.info("Seeded fan user: {}", fanEmail);
        }
        if (!matchRepository.existsById("demo")) {
            MatchEntity demo = new MatchEntity();
            demo.setId("demo");
            demo.setTitle("IND vs AUS · Live T20 Thriller");
            demo.setTeamA("India");
            demo.setTeamAShort("IND");
            demo.setTeamB("Australia");
            demo.setTeamBShort("AUS");
            demo.setVenue("Wankhede Stadium, Mumbai");
            demo.setFormat("T5 Demo");
            demo.setOversPerInnings(oversPerInnings);
            demo.setStatus("LIVE");
            demo.setCurrentInnings(1);
            demo.setCurrentCycle(1);
            demo.setCurrentSeq(0L);
            demo.setSimulatorRunning(true);
            demo.setUpdatedAt(Instant.now());
            matchRepository.save(demo);
            log.info("Seeded always-live demo match (id=demo, {} overs/innings)", oversPerInnings);
        }
    }
}
