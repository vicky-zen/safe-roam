package com.saferoam.anomaly.worker;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.saferoam.anomaly.cache.AnomalyCacheService;
import com.saferoam.anomaly.entity.AnomalyEvent;
import com.saferoam.anomaly.enums.AnomalyType;
import com.saferoam.anomaly.enums.EntityType;
import com.saferoam.anomaly.enums.Severity;
import com.saferoam.anomaly.enums.Status;
import com.saferoam.anomaly.metrics.AnomalyMetrics;
import com.saferoam.anomaly.queue.MessagePublisher;
import com.saferoam.anomaly.queue.model.AnomalyCreatedEvent;
import com.saferoam.anomaly.queue.model.SignalMessage;
import com.saferoam.anomaly.repository.AnomalyEventRepository;
import com.saferoam.anomaly.risk.RiskScoreCalculator;
import com.saferoam.anomaly.rules.RuleMatch;
import com.saferoam.anomaly.rules.RulesEngine;
import com.saferoam.anomaly.scoring.MlScoringClient;
import com.saferoam.anomaly.scoring.ScoringResult;
import com.saferoam.anomaly.webhook.WebhookDeliveryService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;

/**
 * Core anomaly processing pipeline — 10 sequential steps.
 *
 * Step 1:  Consume signal
 * Step 2:  Fetch entity context (from cache or DB/API)
 * Step 3:  Evaluate active rules
 * Step 4:  Call ML Scoring Service
 * Step 5:  Deduplicate (Redis TTL lock)
 * Step 6:  Persist anomaly event
 * Step 7:  Publish anomaly.created
 * Step 8:  Trigger webhooks
 * Step 9:  Update risk score
 * Step 10: Cache entity context (TTL 5 min)
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class AnomalyProcessor {

    private final RulesEngine rulesEngine;
    private final MlScoringClient mlScoringClient;
    private final AnomalyCacheService cacheService;
    private final AnomalyEventRepository anomalyEventRepository;
    private final MessagePublisher messagePublisher;
    private final WebhookDeliveryService webhookDeliveryService;
    private final RiskScoreCalculator riskScoreCalculator;
    private final AnomalyMetrics metrics;
    private final ObjectMapper objectMapper;

    @Value("${anomaly.kafka.topics.anomaly-created:anomaly.created}")
    private String anomalyCreatedTopic;

    @Value("${anomaly.ml.scoring.enabled:false}")
    private boolean mlEnabled;

    /**
     * Processes a single signal through the full 10-step pipeline.
     */
    @Transactional
    public void process(SignalMessage signal) {
        if (signal == null) {
            log.warn("Received null signal — skipping");
            return;
        }

        String entityId = signal.entityId();
        EntityType entityType = parseEntityType(signal.entityType());

        log.info("Processing signal: entityId={} entityType={}", entityId, entityType);
        long start = System.currentTimeMillis();

        // ── Step 1: Signal consumed (already done by KafkaSignalConsumer) ──

        // ── Step 2: Build enriched signal JsonNode ───────────────────────
        JsonNode enrichedSignal = buildEnrichedSignal(signal);

        // ── Step 3: Evaluate rules ────────────────────────────────────────
        List<RuleMatch> matches = rulesEngine.evaluate(enrichedSignal, entityType);
        if (matches.isEmpty()) {
            log.debug("No rules matched for entityId={}", entityId);
            // Still cache context and update risk below
            cacheService.cacheEntityContext(entityId, signal);
            riskScoreCalculator.recalculate(entityId, entityType);
            return;
        }

        log.info("Rules matched: {} matches for entityId={}", matches.size(), entityId);

        // ── Step 4: ML Scoring ────────────────────────────────────────────
        // Inject first matched type as hint for stub
        ObjectNode signalWithHint = ((ObjectNode) enrichedSignal).deepCopy();
        signalWithHint.put("_anomalyTypeHint", matches.get(0).anomalyType().name());
        ScoringResult scoringResult = mlScoringClient.score(signalWithHint);
        log.debug("ML scoring: probability={} confidence={}", scoringResult.anomalyProbability(), scoringResult.confidence());

        // ── Steps 5–10: Process each matched rule ─────────────────────────
        for (RuleMatch match : matches) {

            // Step 5: Deduplicate
            boolean lockAcquired = cacheService.acquireDedupLock(entityId, match.anomalyType().name(), match.cooldownSeconds());
            if (!lockAcquired) {
                log.debug("Dedup lock active for entityId={} anomalyType={} — skipping",
                        entityId, match.anomalyType());
                continue;
            }

            // Step 6: Persist anomaly event
            AnomalyType anomalyType = scoringResult.anomalyType() != null
                    ? scoringResult.anomalyType()
                    : match.anomalyType();

            AnomalyEvent event = AnomalyEvent.builder()
                    .entityId(entityId)
                    .entityType(entityType)
                    .anomalyType(anomalyType)
                    .severity(match.severity())
                    .confidence(scoringResult.confidence())
                    .status(Status.OPEN)
                    .detectedAt(signal.timestamp() != null ? signal.timestamp() : Instant.now())
                    .location(signal.location())
                    .rawSignal(objectMapper.valueToTree(signal))
                    .metadata(signal.metadata())
                    .triggerRule(match.ruleName())
                    .build();

            AnomalyEvent saved = anomalyEventRepository.save(event);
            log.info("Anomaly persisted: id={} type={} severity={}", saved.getId(), anomalyType, match.severity());
            metrics.incrementCreated(anomalyType, match.severity());

            // Step 7: Publish anomaly.created event
            AnomalyCreatedEvent kafkaEvent = new AnomalyCreatedEvent(
                    saved.getId(), entityId, entityType, anomalyType,
                    match.severity(), Status.OPEN, saved.getDetectedAt(), saved.getCorrelationId());
            messagePublisher.publish(anomalyCreatedTopic, entityId, kafkaEvent);

            // Step 8: Trigger webhooks asynchronously
            webhookDeliveryService.deliverAsync("anomaly.created",
                    objectMapper.valueToTree(kafkaEvent));
        }

        // Step 9: Update risk score
        riskScoreCalculator.recalculate(entityId, entityType);

        // Step 10: Cache entity context
        cacheService.cacheEntityContext(entityId, signal);

        metrics.recordProcessingTime(System.currentTimeMillis() - start);
        log.info("Signal processing complete for entityId={} in {}ms", entityId, System.currentTimeMillis() - start);
    }

    private JsonNode buildEnrichedSignal(SignalMessage signal) {
        ObjectNode node = objectMapper.createObjectNode();
        node.put("entityId", signal.entityId());
        node.put("entityType", signal.entityType());
        if (signal.timestamp() != null) node.put("timestamp", signal.timestamp().toString());
        if (signal.location() != null) node.set("location", signal.location());
        if (signal.sensorData() != null) node.set("sensorData", signal.sensorData());
        if (signal.metadata() != null) node.set("metadata", signal.metadata());
        return node;
    }

    private EntityType parseEntityType(String raw) {
        try {
            return EntityType.valueOf(raw.toUpperCase());
        } catch (Exception e) {
            log.warn("Unknown entityType '{}' — defaulting to USER", raw);
            return EntityType.USER;
        }
    }
}
