package live.krikbuzz.service;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Sliding-window rate limiter enforcing max 5 chat messages per 10 seconds per (userId, matchId).
 * Uses Redis sorted sets when Redis is enabled (shared across all backend instances),
 * or an in-memory per-key sliding deque in single-node mode.
 */
@Service
public class ChatRateLimiter {

    private final int maxMessages;
    private final long windowMs;
    private final boolean redisEnabled;
    private final StringRedisTemplate redisTemplate;
    private final ConcurrentHashMap<String, Deque<Long>> localWindows = new ConcurrentHashMap<>();

    public ChatRateLimiter(
            @Value("${app.rate-limit.chat-max-messages:5}") int maxMessages,
            @Value("${app.rate-limit.chat-window-seconds:10}") int windowSeconds,
            @Value("${app.redis.enabled:false}") boolean redisEnabled,
            @Autowired(required = false) StringRedisTemplate redisTemplate) {
        this.maxMessages = maxMessages;
        this.windowMs = windowSeconds * 1000L;
        this.redisEnabled = redisEnabled && redisTemplate != null;
        this.redisTemplate = redisTemplate;
    }

    public RateLimitResult tryConsume(Long userId, String matchId) {
        String key = "rl:chat:" + matchId + ":" + userId;
        long now = System.currentTimeMillis();

        if (redisEnabled) {
            try {
                return tryConsumeRedis(key, now);
            } catch (Exception ignored) {
                // Fall back to local window if Redis is momentarily flaky
            }
        }
        return tryConsumeLocal(key, now);
    }

    private RateLimitResult tryConsumeRedis(String key, long now) {
        long cutoff = now - windowMs;
        redisTemplate.opsForZSet().removeRangeByScore(key, 0, cutoff);
        Long count = redisTemplate.opsForZSet().zCard(key);
        if (count != null && count >= maxMessages) {
            var oldestSet = redisTemplate.opsForZSet().rangeWithScores(key, 0, 0);
            long retrySec = 2;
            if (oldestSet != null && !oldestSet.isEmpty()) {
                Double score = oldestSet.iterator().next().getScore();
                if (score != null) {
                    long remainingMs = (long) (score + windowMs - now);
                    retrySec = Math.max(1, (remainingMs + 999) / 1000);
                }
            }
            return new RateLimitResult(false, 0, retrySec);
        }
        String member = now + "-" + UUID.randomUUID();
        redisTemplate.opsForZSet().add(key, member, now);
        redisTemplate.expire(key, Duration.ofMillis(windowMs + 2000));
        long remaining = Math.max(0, maxMessages - ((count == null ? 0 : count) + 1));
        return new RateLimitResult(true, remaining, 0);
    }

    private RateLimitResult tryConsumeLocal(String key, long now) {
        Deque<Long> deque = localWindows.computeIfAbsent(key, k -> new ArrayDeque<>());
        synchronized (deque) {
            long cutoff = now - windowMs;
            while (!deque.isEmpty() && deque.peekFirst() <= cutoff) {
                deque.pollFirst();
            }
            if (deque.size() >= maxMessages) {
                long oldest = deque.peekFirst();
                long retrySec = Math.max(1, ((oldest + windowMs - now) + 999) / 1000);
                return new RateLimitResult(false, 0, retrySec);
            }
            deque.addLast(now);
            return new RateLimitResult(true, maxMessages - deque.size(), 0);
        }
    }

    public record RateLimitResult(boolean allowed, long remaining, long retryAfterSeconds) {}
}
