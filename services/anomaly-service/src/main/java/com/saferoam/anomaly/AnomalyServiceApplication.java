package com.saferoam.anomaly;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;

/**
 * SafeRoam Anomaly Intelligence Service
 *
 * Standalone Java 17 / Spring Boot 3 microservice providing:
 *   - Real-time anomaly detection via configurable rules engine
 *   - ML scoring integration (defaults to explicitly labeled stub heuristic scoring)
 *   - Risk scoring with Redis caching
 *   - Webhook delivery with HMAC-SHA256 signing and retry
 *   - Kafka signal consumption, local read-model projections, and event publishing
 *   - OpenAPI 3.1 documentation
 *   - Prometheus metrics + OpenTelemetry tracing
 *
 * Maintains its own database and Kafka-driven read models.
 * Never maps directly onto Node-owned tables.
 */
@SpringBootApplication
public class AnomalyServiceApplication {

    public static void main(String[] args) {
        SpringApplication.run(AnomalyServiceApplication.class, args);
    }
}
