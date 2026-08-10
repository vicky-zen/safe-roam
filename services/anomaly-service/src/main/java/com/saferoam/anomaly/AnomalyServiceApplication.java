package com.saferoam.anomaly;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;

/**
 * SafeRoam Anomaly Intelligence Service
 *
 * Standalone Java 21 / Spring Boot 3 microservice providing:
 *   - Real-time anomaly detection via configurable rules engine
 *   - ML scoring integration
 *   - Risk scoring with Redis caching
 *   - Webhook delivery with HMAC-SHA256 signing and retry
 *   - Kafka signal consumption and event publishing
 *   - OpenAPI 3.1 documentation
 *   - Prometheus metrics + OpenTelemetry tracing
 *
 * Integrates read-only with the Node.js SafeRoam API database.
 * Never creates duplicate tables or CRUD APIs for Node-owned entities.
 */
@SpringBootApplication
public class AnomalyServiceApplication {

    public static void main(String[] args) {
        SpringApplication.run(AnomalyServiceApplication.class, args);
    }
}
