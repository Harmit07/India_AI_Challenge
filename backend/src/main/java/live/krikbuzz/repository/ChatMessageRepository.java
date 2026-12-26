package live.krikbuzz.repository;

import live.krikbuzz.model.ChatMessageEntity;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface ChatMessageRepository extends JpaRepository<ChatMessageEntity, Long> {
    List<ChatMessageEntity> findByMatchIdOrderByCreatedAtDesc(String matchId, Pageable pageable);
}
