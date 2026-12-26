package live.krikbuzz.repository;

import live.krikbuzz.model.BallEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface BallRepository extends JpaRepository<BallEntity, Long> {
    List<BallEntity> findByMatchIdAndSeqGreaterThanOrderBySeqAsc(String matchId, long since);

    List<BallEntity> findByMatchIdAndCycleOrderBySeqAsc(String matchId, int cycle);

    List<BallEntity> findByMatchIdAndCycleAndInningsOrderBySeqAsc(String matchId, int cycle, int innings);

    List<BallEntity> findByMatchIdAndCycleAndInningsAndOverNumberOrderBySeqAsc(
            String matchId, int cycle, int innings, int overNumber);

    boolean existsByMatchIdAndCycleAndInningsAndOverNumber(
            String matchId, int cycle, int innings, int overNumber);

    Optional<BallEntity> findByMatchIdAndSeq(String matchId, long seq);

    @Query("SELECT COALESCE(MAX(b.seq), 0) FROM BallEntity b WHERE b.matchId = :matchId")
    long findMaxSeqByMatchId(@Param("matchId") String matchId);
}
