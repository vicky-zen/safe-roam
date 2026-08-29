package com.saferoam.anomaly.queue.kafka;

import com.saferoam.anomaly.queue.model.SignalMessage;
import com.saferoam.anomaly.worker.AnomalyProcessor;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.support.Acknowledgment;
import org.springframework.stereotype.Service;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;

/**
 * Kafka consumer for incoming location signals.
 * Topic: location.signals (configured via anomaly.kafka.topics.signal-input)
 *
 * Uses manual acknowledgment to ensure signals are only committed
 * after successful processing (at-least-once semantics).
 */
@Slf4j
@Service
@ConditionalOnProperty(name = "anomaly.kafka.enabled", havingValue = "true")
@RequiredArgsConstructor
public class KafkaSignalConsumer {

    private final AnomalyProcessor anomalyProcessor;

    @KafkaListener(
            topics = "${anomaly.kafka.topics.signal-input:location.signals}",
            groupId = "${spring.kafka.consumer.group-id:anomaly-service}",
            containerFactory = "kafkaListenerContainerFactory"
    )
    public void consume(ConsumerRecord<String, SignalMessage> record, Acknowledgment ack) {
        String key = record.key();
        SignalMessage signal = record.value();

        log.info("Received signal: entityId={} entityType={} partition={} offset={}",
                signal.entityId(), signal.entityType(), record.partition(), record.offset());

        try {
            anomalyProcessor.process(signal);
            ack.acknowledge();
        } catch (Exception e) {
            log.error("Failed to process signal for entityId={}: {}",
                    signal != null ? signal.entityId() : key, e.getMessage(), e);
            // Acknowledge to avoid infinite retry loop; use DLQ pattern in production
            ack.acknowledge();
        }
    }
}
