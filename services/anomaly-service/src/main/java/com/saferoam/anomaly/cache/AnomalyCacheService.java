package com.saferoam.anomaly.cache;

import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.Optional;

/**
 * Centralised Redis cache operations for the anomaly service.
 *
 * Key namespaces:
 *   anomaly:dedup:{entityId}:{anomalyType}  — deduplication lock
 *   anomaly:ctx:{entityId}                  — entity context snapshot (5 min TTL)
 *   anomaly:risk:{entityId}                 — latest risk score (5 min TTL)
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class AnomalyCacheService {

    private final StringRedisTemplate redis;
    private final ObjectMapper objectMapper;

    @Value("${anomaly.cache.entity-context-ttl-seconds:300}")
    private long entityContextTtlSeconds;

    @Value("${anomaly.cache.dedup-default-cooldown-seconds:60}")
    private long dedupDefaultCooldownSeconds;

    // ── Deduplication ──────────────────────────────────────────

    /**
     * Acquires a deduplication lock for an anomaly type on an entity.
     *
     * @param entityId     entity identifier
     * @param anomalyType  anomaly type string
     * @param cooldownSeconds  TTL for the lock
     * @return true if lock acquired (anomaly should be created), false if lock already exists (skip)
     */
    public boolean acquireDedupLock(String entityId, String anomalyType, long cooldownSeconds) {
        String key = "anomaly:dedup:%s:%s".formatted(entityId, anomalyType);
        long ttl = cooldownSeconds > 0 ? cooldownSeconds : dedupDefaultCooldownSeconds;
        Boolean acquired = redis.opsForValue().setIfAbsent(key, "1", Duration.ofSeconds(ttl));
        return Boolean.TRUE.equals(acquired);
    }

    public void releaseDedupLock(String entityId, String anomalyType) {
        String key = "anomaly:dedup:%s:%s".formatted(entityId, anomalyType);
        redis.delete(key);
    }

    // ── Entity context cache ───────────────────────────────────

    public <T> void cacheEntityContext(String entityId, T context) {
        try {
            String key = "anomaly:ctx:" + entityId;
            String json = objectMapper.writeValueAsString(context);
            redis.opsForValue().set(key, json, Duration.ofSeconds(entityContextTtlSeconds));
        } catch (Exception e) {
            log.warn("Failed to cache entity context for {}: {}", entityId, e.getMessage());
        }
    }

    public <T> Optional<T> getEntityContext(String entityId, Class<T> type) {
        try {
            String key = "anomaly:ctx:" + entityId;
            String json = redis.opsForValue().get(key);
            if (json == null) return Optional.empty();
            return Optional.of(objectMapper.readValue(json, type));
        } catch (Exception e) {
            log.warn("Failed to read entity context for {}: {}", entityId, e.getMessage());
            return Optional.empty();
        }
    }

    // ── Risk score cache ───────────────────────────────────────

    public void cacheRiskScore(String entityId, int score) {
        String key = "anomaly:risk:" + entityId;
        redis.opsForValue().set(key, String.valueOf(score), Duration.ofSeconds(entityContextTtlSeconds));
    }

    public Optional<Integer> getCachedRiskScore(String entityId) {
        String key = "anomaly:risk:" + entityId;
        String val = redis.opsForValue().get(key);
        return val == null ? Optional.empty() : Optional.of(Integer.parseInt(val));
    }

    // ── Generic helpers ────────────────────────────────────────

    public void evict(String key) {
        redis.delete(key);
    }
}
