package com.saferoam.anomaly.metrics;

import com.saferoam.anomaly.enums.AnomalyType;
import com.saferoam.anomaly.enums.Severity;
import io.micrometer.core.instrument.*;
import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Micrometer metrics for the anomaly processing pipeline.
 *
 * Metrics exposed (Prometheus format):
 *   anomaly_created_total{type,severity}     — counter
 *   anomaly_processing_time_ms               — timer histogram
 *   anomaly_open_count                       — gauge
 *   webhook_delivery_success_total           — counter
 *   webhook_delivery_failure_total           — counter
 */
@Component
@RequiredArgsConstructor
public class AnomalyMetrics {

    private final MeterRegistry registry;

    private final AtomicLong openAnomalyCount = new AtomicLong(0);

    @PostConstruct
    void init() {
        Gauge.builder("anomaly.open.count", openAnomalyCount, AtomicLong::get)
                .description("Current count of OPEN anomalies")
                .register(registry);
    }

    public void incrementCreated(AnomalyType type, Severity severity) {
        incrementCreated(type, severity, "unknown");
    }

    public void incrementCreated(AnomalyType type, Severity severity, String scoringMode) {
        Counter.builder("anomaly.created")
                .description("Total anomalies created")
                .tag("type", type.name())
                .tag("severity", severity.name())
                .tag("scoring_mode", scoringMode != null && !scoringMode.isBlank() ? scoringMode : "unknown")
                .register(registry)
                .increment();
        openAnomalyCount.incrementAndGet();
    }

    public void recordProcessingTime(long elapsedMs) {
        Timer.builder("anomaly.processing.time")
                .description("Signal processing pipeline duration")
                .register(registry)
                .record(elapsedMs, TimeUnit.MILLISECONDS);
    }

    public void decrementOpen() {
        openAnomalyCount.decrementAndGet();
    }

    public void incrementWebhookSuccess() {
        Counter.builder("webhook.delivery.success")
                .description("Successful webhook deliveries")
                .register(registry)
                .increment();
    }

    public void incrementWebhookFailure() {
        Counter.builder("webhook.delivery.failure")
                .description("Failed webhook deliveries")
                .register(registry)
                .increment();
    }
}
