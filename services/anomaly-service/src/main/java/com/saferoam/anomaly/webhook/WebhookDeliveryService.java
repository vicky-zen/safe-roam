package com.saferoam.anomaly.webhook;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.saferoam.anomaly.entity.Webhook;
import com.saferoam.anomaly.entity.WebhookDeliveryLog;
import com.saferoam.anomaly.repository.WebhookDeliveryLogRepository;
import com.saferoam.anomaly.repository.WebhookRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClient;

import java.time.Duration;
import java.time.Instant;
import java.util.List;

/**
 * Delivers webhook payloads to registered endpoints.
 *
 * Delivery flow:
 *   1. Find all active webhooks subscribed to the eventType
 *   2. Sign the payload with HMAC-SHA256
 *   3. POST to endpoint with X-Signature header
 *   4. Record success/failure in webhook_delivery_log
 *   5. Schedule retry via next_retry_at on failure
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class WebhookDeliveryService {

    private final WebhookRepository webhookRepository;
    private final WebhookDeliveryLogRepository deliveryLogRepository;
    private final WebhookRetryScheduler retryScheduler;
    private final ObjectMapper objectMapper;
    private final WebClient.Builder webClientBuilder;

    @Value("${anomaly.webhook.delivery-timeout-ms:5000}")
    private long timeoutMs;

    /**
     * Delivers the event asynchronously to all matching active webhooks.
     */
    @Async
    public void deliverAsync(String eventType, JsonNode payload) {
        List<Webhook> webhooks = webhookRepository.findByActiveTrue();

        webhooks.stream()
                .filter(w -> isSubscribed(w, eventType))
                .forEach(w -> deliver(w, eventType, payload, 1));
    }

    /**
     * Attempts delivery to a single webhook. Records result in delivery log.
     */
    public void deliver(Webhook webhook, String eventType, JsonNode payload, int attemptNumber) {
        String payloadStr;
        try {
            payloadStr = objectMapper.writeValueAsString(payload);
        } catch (Exception e) {
            log.error("Failed to serialize webhook payload: {}", e.getMessage());
            return;
        }

        String signature = HmacSigner.sign(webhook.getSecret(), payloadStr);
        WebhookDeliveryLog logEntry = WebhookDeliveryLog.builder()
                .webhookId(webhook.getId())
                .eventType(eventType)
                .payload(payload)
                .attemptNumber(attemptNumber)
                .build();

        try {
            var response = webClientBuilder.build()
                    .post()
                    .uri(webhook.getUrl())
                    .header("Content-Type", "application/json")
                    .header("X-Signature", signature)
                    .header("X-Event-Type", eventType)
                    .bodyValue(payloadStr)
                    .retrieve()
                    .toBodilessEntity()
                    .timeout(Duration.ofMillis(timeoutMs))
                    .block();

            int statusCode = response != null ? response.getStatusCode().value() : 0;
            boolean success = statusCode >= 200 && statusCode < 300;

            logEntry.setStatusCode(statusCode);
            logEntry.setSuccess(success);
            logEntry.setDeliveredAt(Instant.now());

            if (!success && attemptNumber < 3) {
                logEntry.setNextRetryAt(retryScheduler.nextRetryTime(attemptNumber));
            }

            log.info("Webhook delivery: webhookId={} eventType={} attempt={} status={} success={}",
                    webhook.getId(), eventType, attemptNumber, statusCode, success);

        } catch (Exception e) {
            log.warn("Webhook delivery failed: webhookId={} attempt={} error={}",
                    webhook.getId(), attemptNumber, e.getMessage());
            logEntry.setErrorMessage(e.getMessage());
            logEntry.setSuccess(false);
            if (attemptNumber < 3) {
                logEntry.setNextRetryAt(retryScheduler.nextRetryTime(attemptNumber));
            }
        }

        deliveryLogRepository.save(logEntry);
    }

    private boolean isSubscribed(Webhook webhook, String eventType) {
        JsonNode events = webhook.getEvents();
        if (events == null || events.isEmpty()) return false;
        for (JsonNode e : events) {
            if (eventType.equals(e.asText())) return true;
        }
        return false;
    }
}
