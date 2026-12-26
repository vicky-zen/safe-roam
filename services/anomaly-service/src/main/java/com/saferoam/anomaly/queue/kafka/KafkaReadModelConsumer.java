package com.saferoam.anomaly.queue.kafka;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.saferoam.anomaly.queue.model.EventEnvelope;
import com.saferoam.anomaly.queue.model.JourneyLifecyclePayload;
import com.saferoam.anomaly.queue.model.ZoneFlaggedPayload;
import com.saferoam.anomaly.readmodel.ReadModelProjector;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.support.Acknowledgment;
import org.springframework.stereotype.Service;

/**
 * Kafka consumer maintaining anomaly-service's owned read models for
 * {@code journey.lifecycle} and {@code community.zone_flagged}.
 */
@Slf4j
@Service
@ConditionalOnProperty(name = "anomaly.kafka.enabled", havingValue = "true")
@RequiredArgsConstructor
public class KafkaReadModelConsumer {

    private static final TypeReference<EventEnvelope<JourneyLifecyclePayload>> JOURNEY_ENVELOPE =
            new TypeReference<>() {};
    private static final TypeReference<EventEnvelope<ZoneFlaggedPayload>> ZONE_ENVELOPE =
            new TypeReference<>() {};

    private final ReadModelProjector readModelProjector;
    private final ObjectMapper objectMapper;

    @KafkaListener(
            topics = "${anomaly.kafka.topics.journey-lifecycle:journey.lifecycle}",
            groupId = "${spring.kafka.consumer.group-id:anomaly-service}",
            containerFactory = "kafkaListenerContainerFactory"
    )
    public void consumeJourneyLifecycle(ConsumerRecord<String, String> record, Acknowledgment ack) {
        try {
            if (record.value() != null && !record.value().isBlank()) {
                EventEnvelope<JourneyLifecyclePayload> envelope =
                        objectMapper.readValue(record.value(), JOURNEY_ENVELOPE);
                readModelProjector.projectJourneyLifecycle(envelope);
            }
        } catch (Exception e) {
            log.error("Failed to project journey.lifecycle key={}: {}", record.key(), e.getMessage(), e);
        } finally {
            ack.acknowledge();
        }
    }

    @KafkaListener(
            topics = "${anomaly.kafka.topics.zone-flagged:community.zone_flagged}",
            groupId = "${spring.kafka.consumer.group-id:anomaly-service}",
            containerFactory = "kafkaListenerContainerFactory"
    )
    public void consumeZoneFlagged(ConsumerRecord<String, String> record, Acknowledgment ack) {
        try {
            if (record.value() != null && !record.value().isBlank()) {
                EventEnvelope<ZoneFlaggedPayload> envelope =
                        objectMapper.readValue(record.value(), ZONE_ENVELOPE);
                readModelProjector.projectZoneFlagged(envelope);
            }
        } catch (Exception e) {
            log.error("Failed to project community.zone_flagged key={}: {}", record.key(), e.getMessage(), e);
        } finally {
            ack.acknowledge();
        }
    }
}
