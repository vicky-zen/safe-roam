package com.saferoam.anomaly.risk;

import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.saferoam.anomaly.cache.AnomalyCacheService;
import com.saferoam.anomaly.dto.response.RiskScoreResponse;
import com.saferoam.anomaly.entity.RiskScoreSnapshot;
import com.saferoam.anomaly.enums.EntityType;
import com.saferoam.anomaly.enums.Severity;
import com.saferoam.anomaly.enums.Status;
import com.saferoam.anomaly.repository.AnomalyEventRepository;
import com.saferoam.anomaly.repository.RiskScoreSnapshotRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;

/**
 * Calculates and persists entity risk scores.
 *
 * Score formula (0–100):
 *   - Anomaly frequency (last 24h):       weight 30%
 *   - Severity-weighted score:            weight 50%
 *   - Unresolved ratio:                   weight 20%
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class RiskScoreCalculator {

    private final AnomalyEventRepository anomalyEventRepository;
    private final RiskScoreSnapshotRepository snapshotRepository;
    private final AnomalyCacheService cacheService;

    private static final double WEIGHT_FREQUENCY = 0.30;
    private static final double WEIGHT_SEVERITY  = 0.50;
    private static final double WEIGHT_UNRESOLVED = 0.20;
    private static final int    MAX_FREQ_ANOMALIES = 20; // 20+ anomalies in 24h = max frequency score

    @Transactional
    public int recalculate(String entityId, EntityType entityType) {
        Instant since24h = Instant.now().minus(24, ChronoUnit.HOURS);

        // Fetch recent anomalies for entity
        var allRecent = anomalyEventRepository.findWithFilters(
                entityId, entityType, null, null, null, since24h, null,
                org.springframework.data.domain.PageRequest.of(0, 200)).getContent();

        if (allRecent.isEmpty()) {
            cacheService.cacheRiskScore(entityId, 0);
            return 0;
        }

        // ── Frequency score (0–100) ────────────────────────────
        int count = allRecent.size();
        double freqScore = Math.min(100.0, (double) count / MAX_FREQ_ANOMALIES * 100.0);

        // ── Severity score (weighted average, 0–100) ───────────
        double totalSeverity = allRecent.stream()
                .mapToInt(a -> a.getSeverity().getNumericValue())
                .average()
                .orElse(0.0);
        double severityScore = totalSeverity; // already 0–100

        // ── Unresolved ratio ───────────────────────────────────
        long unresolvedCount = allRecent.stream()
                .filter(a -> a.getStatus() == Status.OPEN || a.getStatus() == Status.ACKNOWLEDGED)
                .count();
        double unresolvedRatio = (double) unresolvedCount / count;
        double unresolvedScore = unresolvedRatio * 100.0;

        // ── Composite score ────────────────────────────────────
        int score = (int) Math.round(
                freqScore    * WEIGHT_FREQUENCY +
                severityScore * WEIGHT_SEVERITY  +
                unresolvedScore * WEIGHT_UNRESOLVED);

        score = Math.max(0, Math.min(100, score));

        // ── Build breakdown ────────────────────────────────────
        ObjectNode breakdown = JsonNodeFactory.instance.objectNode();
        breakdown.put("anomalyCount24h", count);
        breakdown.put("frequencyScore", freqScore);
        breakdown.put("severityScore", severityScore);
        breakdown.put("unresolvedScore", unresolvedScore);
        breakdown.put("unresolvedCount", unresolvedCount);

        // ── Persist snapshot ───────────────────────────────────
        snapshotRepository.save(RiskScoreSnapshot.builder()
                .entityId(entityId)
                .entityType(entityType)
                .riskScore(score)
                .breakdown(breakdown)
                .build());

        // ── Update cache ───────────────────────────────────────
        cacheService.cacheRiskScore(entityId, score);

        log.info("Risk score calculated: entityId={} score={}", entityId, score);
        return score;
    }

    public RiskScoreResponse getScore(String entityId, EntityType entityType) {
        // Try cache first
        var cached = cacheService.getCachedRiskScore(entityId);
        if (cached.isPresent()) {
            return new RiskScoreResponse(entityId, entityType, cached.get(),
                    JsonNodeFactory.instance.objectNode(), Instant.now());
        }

        // Try DB snapshot
        return snapshotRepository.findLatest(entityId, entityType)
                .map(s -> new RiskScoreResponse(entityId, entityType, s.getRiskScore(),
                        s.getBreakdown(), s.getCreatedAt()))
                .orElseGet(() -> {
                    int score = recalculate(entityId, entityType);
                    return new RiskScoreResponse(entityId, entityType, score,
                            JsonNodeFactory.instance.objectNode(), Instant.now());
                });
    }
}
