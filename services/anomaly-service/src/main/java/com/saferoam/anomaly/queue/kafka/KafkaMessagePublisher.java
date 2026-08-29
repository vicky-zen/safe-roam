package com.saferoam.anomaly.queue.kafka;

import com.saferoam.anomaly.queue.MessagePublisher;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Service;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;

/**
 * Kafka implementation of MessagePublisher.
 * Uses Spring KafkaTemplate with JSON serialization.
 */
@Slf4j
@Service
@ConditionalOnProperty(name = "anomaly.kafka.enabled", havingValue = "true")
@RequiredArgsConstructor
public class KafkaMessagePublisher implements MessagePublisher {

    private final KafkaTemplate<String, Object> kafkaTemplate;

    @Override
    public void publish(String topic, String key, Object payload) {
        kafkaTemplate.send(topic, key, payload)
                .whenComplete((result, ex) -> {
                    if (ex != null) {
                        log.error("Failed to publish to topic={} key={}: {}", topic, key, ex.getMessage());
                    } else {
                        log.debug("Published to topic={} key={} partition={} offset={}",
                                topic, key,
                                result.getRecordMetadata().partition(),
                                result.getRecordMetadata().offset());
                    }
                });
    }
}
