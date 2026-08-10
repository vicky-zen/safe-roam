package com.saferoam.anomaly.queue;

/**
 * Abstraction for publishing messages to the message bus.
 * Default implementation: Kafka.
 * Can be swapped for RabbitMQ without touching business logic.
 */
public interface MessagePublisher {

    /**
     * Publish an event to the specified topic/queue.
     *
     * @param topic   topic or queue name
     * @param key     partition/routing key (entity ID is a good choice)
     * @param payload the message payload (serialized to JSON)
     */
    void publish(String topic, String key, Object payload);
}
