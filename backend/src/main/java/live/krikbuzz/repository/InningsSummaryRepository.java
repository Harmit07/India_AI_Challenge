package live.krikbuzz.repository;

import live.krikbuzz.model.InningsSummaryEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface InningsSummaryRepository extends JpaRepository<InningsSummaryEntity, Long> {
    List<InningsSummaryEntity> findByMatchIdAndCycleOrderByInningsAsc(String matchId, int cycle);
    Optional<InningsSummaryEntity> findByMatchIdAndCycleAndInnings(String matchId, int cycle, int innings);
}
