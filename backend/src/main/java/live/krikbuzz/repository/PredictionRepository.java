package live.krikbuzz.repository;

import live.krikbuzz.model.PredictionEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface PredictionRepository extends JpaRepository<PredictionEntity, Long> {
    boolean existsByMatchIdAndCycleAndUserIdAndInningsAndOverNumber(
            String matchId, int cycle, Long userId, int innings, int overNumber);

    List<PredictionEntity> findByMatchIdAndCycleAndInningsAndOverNumberAndStatus(
            String matchId, int cycle, int innings, int overNumber, String status);

    List<PredictionEntity> findByMatchIdOrderByCreatedAtDesc(String matchId);

    List<PredictionEntity> findByMatchIdAndUserIdOrderByCreatedAtDesc(String matchId, Long userId);
}
