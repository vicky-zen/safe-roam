package com.saferoam.anomaly.queue.kafka;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.saferoam.anomaly.queue.model.EventEnvelope;
import com.saferoam.anomaly.queue.model.LocationSignalPayload;
import com.saferoam.anomaly.queue.model.SignalMessage;
import com.saferoam.anomaly.readmodel.ReadModelProjector;
import com.saferoam.anomaly.worker.AnomalyProcessor;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.support.Acknowledgment;
import org.springframework.stereotype.Service;

import java.util.Optional;

/**
 * Kafka consumer for incoming location telemetry on {@code location.signals}.
 *
 * Accepts canonical Node {@link EventEnvelope}&lt;{@link LocationSignalPayload}&gt;
 * messages (projecting them into anomaly-service's owned read-model tables before
 * running rules evaluation) as well as legacy direct {@link SignalMessage} payloads.
 */
@Slf4j
@Service
@ConditionalOnProperty(name = "anomaly.kafka.enabled", havingValue = "true")
@RequiredArgsConstructor
public class KafkaSignalConsumer {

    private static final TypeReference<EventEnvelope<LocationSignalPayload>> ENVELOPE_TYPE =
            new TypeReference<>() {};

    private final ReadModelProjector readModelProjector;
    private final AnomalyProcessor anomalyProcessor;
    private final ObjectMapper objectMapper;

    @KafkaListener(
            topics = "${anomaly.kafka.topics.signal-input:location.signals}",
            groupId = "${spring.kafka.consumer.group-id:anomaly-service}",
            containerFactory = "kafkaListenerContainerFactory"
    )
    public void consume(ConsumerRecord<String, String> record, Acknowledgment ack) {
        String key = record.key();
        String raw = record.value();

        if (raw == null || raw.isBlank()) {
            log.warn("Received empty location.signals record key={} partition={} offset={} — skipping",
                    key, record.partition(), record.offset());
            ack.acknowledge();
            return;
        }

        try {
            handleRawSignal(raw);
            ack.acknowledge();
        } catch (Exception e) {
            log.error("Failed to process location.signals record key={} partition={} offset={}: {}",
                    key, record.partition(), record.offset(), e.getMessage(), e);
            // Acknowledge to avoid infinite poison-pill loop; forward to DLQ in broker/relay config
            ack.acknowledge();
        }
    }

    public void handleRawSignal(String rawJson) throws Exception {
        JsonNode root = objectMapper.readTree(rawJson);
        if (root == null || !root.isObject()) {
            log.warn("Ignoring non-object location.signals payload");
            return;
        }

        if (root.has("eventType") && root.has("payload")) {
            EventEnvelope<LocationSignalPayload> envelope = objectMapper.convertValue(root, ENVELOPE_TYPE);
            Optional<SignalMessage> mapped = readModelProjector.projectLocationSignal(envelope);
            if (mapped.isEmpty()) {
                return;
            }
            SignalMessage signal = mapped.get();
            log.info("Projected location.signals envelope eventId={} entityId={}",
                    envelope.eventId(), signal.entityId());
            anomalyProcessor.process(signal);
            return;
        }

        SignalMessage signal = objectMapper.treeToValue(root, SignalMessage.class);
        if (signal == null || signal.entityId() == null || signal.entityId().isBlank()) {
            log.warn("Ignoring invalid direct SignalMessage missing entityId");
            return;
        }
        anomalyProcessor.process(signal);
    }
}
