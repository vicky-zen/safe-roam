package com.saferoam.anomaly.queue.model;

import com.fasterxml.jackson.databind.JsonNode;

import java.time.Instant;

/**
 * Inbound signal message consumed from the Kafka topic.
 * Published by the Node.js API service after each location ping.
 */
public record SignalMessage(
        String entityId,
        String entityType,
        Instant timestamp,
        JsonNode location,
        JsonNode sensorData,
        JsonNode metadata
) {}
