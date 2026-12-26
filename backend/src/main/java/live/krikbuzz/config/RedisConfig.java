package live.krikbuzz.config;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import live.krikbuzz.websocket.EventBroadcaster;
import live.krikbuzz.websocket.MatchWebSocketHandler;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.listener.PatternTopic;
import org.springframework.data.redis.listener.RedisMessageListenerContainer;

import java.nio.charset.StandardCharsets;

/**
 * Activated only when APP_REDIS_ENABLED=true so zero-setup local dev needs no Redis server.
 * Powers G1: fan-out across 2+ Spring Boot instances via Redis Pub/Sub and shared chat rate-limiting.
 */
@Configuration
@ConditionalOnProperty(name = "app.redis.enabled", havingValue = "true")
public class RedisConfig {

    private static final Logger log = LoggerFactory.getLogger(RedisConfig.class);

    @Bean
    public LettuceConnectionFactory redisConnectionFactory(
            @Value("${spring.data.redis.host:localhost}") String host,
            @Value("${spring.data.redis.port:6379}") int port,
            @Value("${spring.data.redis.password:}") String password) {
        RedisStandaloneConfiguration config = new RedisStandaloneConfiguration(host, port);
        if (password != null && !password.isBlank()) {
            config.setPassword(password);
        }
        return new LettuceConnectionFactory(config);
    }

    @Bean
    public StringRedisTemplate stringRedisTemplate(LettuceConnectionFactory factory) {
        return new StringRedisTemplate(factory);
    }

    @Bean
    public RedisMessageListenerContainer redisListenerContainer(
            LettuceConnectionFactory factory,
            MatchWebSocketHandler wsHandler,
            ObjectMapper objectMapper) {
        RedisMessageListenerContainer container = new RedisMessageListenerContainer();
        container.setConnectionFactory(factory);
        container.addMessageListener((message, pattern) -> {
            try {
                String channel = new String(message.getChannel(), StandardCharsets.UTF_8);
                String matchId = channel.startsWith(EventBroadcaster.CHANNEL_PREFIX)
                        ? channel.substring(EventBroadcaster.CHANNEL_PREFIX.length())
                        : channel;
                String json = new String(message.getBody(), StandardCharsets.UTF_8);
                JsonNode node = objectMapper.readTree(json);
                String type = node.has("type") ? node.get("type").asText() : "event";
                Long seq = node.has("seq") && node.get("seq").isNumber() ? node.get("seq").asLong() : null;
                wsHandler.broadcastPreSerialized(matchId, type, seq, json);
            } catch (Exception e) {
                log.warn("Error handling Redis pub/sub message: {}", e.getMessage());
            }
        }, new PatternTopic(EventBroadcaster.CHANNEL_PREFIX + "*"));
        return container;
    }
}
