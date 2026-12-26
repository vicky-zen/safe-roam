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
import com.saferoam.anomaly.queue.model.AnomalyCreatedPayload;
import com.saferoam.anomaly.queue.model.EventEnvelope;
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
import java.util.UUID;

/**
 * Core anomaly processing pipeline:
 * consumes signals, evaluates rules, scores (labeling stub scores honestly),
 * deduplicates, persists anomaly events, publishes canonical Node-compatible
 * {@code anomaly.created} {@link EventEnvelope} messages, triggers webhooks,
 * and recalculates entity risk scores.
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
    private String anomalyCreatedTopic = "anomaly.created";

    /**
     * Processes a single signal through the full pipeline.
     */
    @Transactional
    public void process(SignalMessage signal) {
        if (signal == null || signal.entityId() == null || signal.entityId().isBlank()) {
            log.warn("Received null or empty-entity signal — skipping");
            return;
        }

        String entityId = signal.entityId();
        EntityType entityType = parseEntityType(signal.entityType());

        log.info("Processing signal: entityId={} entityType={}", entityId, entityType);
        long start = System.currentTimeMillis();

        JsonNode enrichedSignal = buildEnrichedSignal(signal);

        List<RuleMatch> matches = rulesEngine.evaluate(enrichedSignal, entityType);
        if (matches.isEmpty()) {
            log.debug("No rules matched for entityId={}", entityId);
            cacheService.cacheEntityContext(entityId, signal);
            riskScoreCalculator.recalculate(entityId, entityType);
            return;
        }

        log.info("Rules matched: {} matches for entityId={}", matches.size(), entityId);

        ObjectNode signalWithHint = ((ObjectNode) enrichedSignal).deepCopy();
        signalWithHint.put("_anomalyTypeHint", matches.get(0).anomalyType().name());
        ScoringResult scoringResult = mlScoringClient.score(signalWithHint);
        if (scoringResult.isStub()) {
            log.info("STUB scoring applied ({}/{}): probability={} (not real ML)",
                    scoringResult.scoringMode(), scoringResult.modelName(), scoringResult.anomalyProbability());
        } else {
            log.debug("ML scoring ({}): probability={} confidence={}",
                    scoringResult.modelName(), scoringResult.anomalyProbability(), scoringResult.confidence());
        }

        String sessionId = extractText(signal.metadata(), "sessionId");
        String userId = extractText(signal.metadata(), "userId");
        String effectiveUserId = userId != null ? userId : entityId;
        String traceparent = extractText(signal.metadata(), "traceparent");
        Double lastLat = extractDouble(signal.location(), "lat");
        Double lastLng = extractDouble(signal.location(), "lng");

        for (RuleMatch match : matches) {
            boolean lockAcquired = cacheService.acquireDedupLock(
                    entityId, match.anomalyType().name(), match.cooldownSeconds());
            if (!lockAcquired) {
                log.debug("Dedup lock active for entityId={} anomalyType={} — skipping",
                        entityId, match.anomalyType());
                continue;
            }

            AnomalyType anomalyType = scoringResult.anomalyType() != null
                    ? scoringResult.anomalyType()
                    : match.anomalyType();

            ObjectNode metadataWithScoring = buildMetadataWithScoring(signal.metadata(), scoringResult);
            Instant detectedAt = signal.timestamp() != null ? signal.timestamp() : Instant.now();

            AnomalyEvent event = AnomalyEvent.builder()
                    .entityId(entityId)
                    .entityType(entityType)
                    .anomalyType(anomalyType)
                    .severity(match.severity())
                    .confidence(scoringResult.confidence())
                    .status(Status.OPEN)
                    .detectedAt(detectedAt)
                    .location(signal.location())
                    .rawSignal(objectMapper.valueToTree(signal))
                    .metadata(metadataWithScoring)
                    .triggerRule(match.ruleName())
                    .build();

            AnomalyEvent saved = anomalyEventRepository.save(event);
            UUID anomalyId = saved.getId() != null ? saved.getId() : UUID.randomUUID();
            log.info("Anomaly persisted: id={} type={} severity={} scoringMode={} isStub={}",
                    anomalyId, anomalyType, match.severity(), scoringResult.scoringMode(), scoringResult.isStub());
            metrics.incrementCreated(anomalyType, match.severity(), scoringResult.scoringMode());

            EventEnvelope<AnomalyCreatedPayload> envelope = buildAnomalyCreatedEnvelope(
                    anomalyId,
                    sessionId,
                    effectiveUserId,
                    anomalyType,
                    match.severity(),
                    lastLat,
                    lastLng,
                    detectedAt,
                    traceparent);

            String partitionKey = sessionId != null ? sessionId : effectiveUserId;
            messagePublisher.publish(anomalyCreatedTopic, partitionKey, envelope);

            webhookDeliveryService.deliverAsync("anomaly.created", objectMapper.valueToTree(envelope));
        }

        riskScoreCalculator.recalculate(entityId, entityType);
        cacheService.cacheEntityContext(entityId, signal);

        metrics.recordProcessingTime(System.currentTimeMillis() - start);
        log.info("Signal processing complete for entityId={} in {}ms", entityId, System.currentTimeMillis() - start);
    }

    public EventEnvelope<AnomalyCreatedPayload> buildAnomalyCreatedEnvelope(
            UUID anomalyId,
            String sessionId,
            String userId,
            AnomalyType anomalyType,
            Severity severity,
            Double lastLat,
            Double lastLng,
            Instant detectedAt,
            String traceparent) {
        String eventId = UUID.randomUUID().toString();
        String occurredAt = (detectedAt != null ? detectedAt : Instant.now()).toString();
        String partitionKey = sessionId != null && !sessionId.isBlank() ? sessionId : userId;
        String idempotencyKey = "anomaly:" + anomalyId;

        AnomalyCreatedPayload payload = new AnomalyCreatedPayload(
                anomalyId.toString(),
                sessionId,
                userId,
                mapAlertType(anomalyType),
                mapSeverity(severity),
                severity.getNumericValue(),
                lastLat,
                lastLng);

        return new EventEnvelope<>(
                eventId,
                "anomaly.created",
                EventEnvelope.SCHEMA_VERSION_1_0,
                "anomaly-service",
                occurredAt,
                idempotencyKey,
                traceparent,
                partitionKey,
                payload);
    }

    static String mapAlertType(AnomalyType anomalyType) {
        return switch (anomalyType) {
            case ROUTE_DEVIATION -> "off_route";
            case INACTIVITY_TIMEOUT, SIGNAL_LOSS -> "ping_silence";
            case SOS_TRIGGERED -> "manual_sos";
            default -> anomalyType.name().toLowerCase();
        };
    }

    static String mapSeverity(Severity severity) {
        return switch (severity) {
            case LOW -> "soft";
            case MEDIUM -> "medium";
            case HIGH -> "high";
            case CRITICAL -> "critical";
        };
    }

    private ObjectNode buildMetadataWithScoring(JsonNode existing, ScoringResult scoringResult) {
        ObjectNode metadata = existing != null && existing.isObject()
                ? ((ObjectNode) existing).deepCopy()
                : objectMapper.createObjectNode();
        ObjectNode scoring = objectMapper.createObjectNode();
        scoring.put("isStub", scoringResult.isStub());
        scoring.put("scoringMode", scoringResult.scoringMode());
        scoring.put("modelName", scoringResult.modelName());
        scoring.put("probability", scoringResult.anomalyProbability());
        scoring.put("confidence", scoringResult.confidence());
        metadata.set("scoring", scoring);
        return metadata;
    }

    private JsonNode buildEnrichedSignal(SignalMessage signal) {
        ObjectNode node = objectMapper.createObjectNode();
        node.put("entityId", signal.entityId());
        node.put("entityType", signal.entityType());
        if (signal.timestamp() != null) {
            node.put("timestamp", signal.timestamp().toString());
        }
        if (signal.location() != null) {
            node.set("location", signal.location());
        }
        if (signal.sensorData() != null) {
            node.set("sensorData", signal.sensorData());
        }
        if (signal.metadata() != null) {
            node.set("metadata", signal.metadata());
        }
        return node;
    }

    private static String extractText(JsonNode node, String field) {
        if (node == null || !node.has(field) || node.get(field).isNull()) {
            return null;
        }
        String text = node.get(field).asText();
        return text == null || text.isBlank() ? null : text;
    }

    private static Double extractDouble(JsonNode node, String field) {
        if (node == null || !node.has(field) || node.get(field).isNull() || !node.get(field).isNumber()) {
            return null;
        }
        double value = node.get(field).doubleValue();
        return Double.isFinite(value) ? value : null;
    }

    private EntityType parseEntityType(String raw) {
        if (raw == null || raw.isBlank()) {
            return EntityType.USER;
        }
        try {
            return EntityType.valueOf(raw.toUpperCase());
        } catch (IllegalArgumentException e) {
            log.warn("Unknown entityType '{}' — defaulting to USER", raw);
            return EntityType.USER;
        }
    }
}
