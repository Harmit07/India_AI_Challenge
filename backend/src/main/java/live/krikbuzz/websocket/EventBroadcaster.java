package live.krikbuzz.websocket;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.Map;

/**
 * Publishes match events to local WebSocket sessions directly, or through
 * Redis Pub/Sub when APP_REDIS_ENABLED=true (G1: multi-instance horizontal scaling).
 */
@Component
public class EventBroadcaster {

    public static final String CHANNEL_PREFIX = "krikbuzz:match:";
    private static final Logger log = LoggerFactory.getLogger(EventBroadcaster.class);

    private final MatchWebSocketHandler wsHandler;
    private final ObjectMapper objectMapper;
    private final boolean redisEnabled;
    private final StringRedisTemplate redisTemplate;

    public EventBroadcaster(
            MatchWebSocketHandler wsHandler,
            ObjectMapper objectMapper,
            @Value("${app.redis.enabled:false}") boolean redisEnabled,
            @Autowired(required = false) StringRedisTemplate redisTemplate) {
        this.wsHandler = wsHandler;
        this.objectMapper = objectMapper;
        this.redisEnabled = redisEnabled && redisTemplate != null;
        this.redisTemplate = redisTemplate;
        if (this.redisEnabled) {
            log.info("EventBroadcaster running in REDIS PUB/SUB mode (G1 multi-instance scaling)");
        } else {
            log.info("EventBroadcaster running in LOCAL IN-PROCESS mode");
        }
    }

    public boolean isRedisEnabled() {
        return redisEnabled;
    }

    public void publish(String matchId, Map<String, Object> payload) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    publishNow(matchId, payload);
                }
            });
            return;
        }
        publishNow(matchId, payload);
    }

    private void publishNow(String matchId, Map<String, Object> payload) {
        try {
            String json = objectMapper.writeValueAsString(payload);
            String type = String.valueOf(payload.getOrDefault("type", "event"));
            Long seq = payload.get("seq") instanceof Number n ? n.longValue() : null;

            if (redisEnabled) {
                redisTemplate.convertAndSend(CHANNEL_PREFIX + matchId, json);
            } else {
                wsHandler.broadcastPreSerialized(matchId, type, seq, json);
            }
        } catch (Exception e) {
            log.error("Failed to publish event for match {}", matchId, e);
        }
    }
}
