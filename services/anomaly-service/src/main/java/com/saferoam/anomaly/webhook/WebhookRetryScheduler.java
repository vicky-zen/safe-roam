package com.saferoam.anomaly.webhook;

import com.saferoam.anomaly.entity.Webhook;
import com.saferoam.anomaly.entity.WebhookDeliveryLog;
import com.saferoam.anomaly.repository.WebhookDeliveryLogRepository;
import com.saferoam.anomaly.repository.WebhookRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * Scheduled retry processor for failed webhook deliveries.
 *
 * Retry schedule (per spec):
 *   Attempt 1: immediate
 *   Attempt 2: +10 seconds
 *   Attempt 3: +30 seconds
 *
 * Runs every 15 seconds to process pending retries.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class WebhookRetryScheduler {

    private static final int[] RETRY_DELAYS_SECONDS = {0, 10, 30};

    private final WebhookDeliveryLogRepository deliveryLogRepository;
    private final WebhookRepository webhookRepository;
    private final WebhookDeliveryService deliveryService;

    @Scheduled(fixedDelay = 15_000)
    public void processRetries() {
        List<WebhookDeliveryLog> pending = deliveryLogRepository.findPendingRetries(Instant.now());
        if (pending.isEmpty()) return;

        log.info("Processing {} pending webhook retries", pending.size());

        for (WebhookDeliveryLog log : pending) {
            Optional<Webhook> webhook = webhookRepository.findById(log.getWebhookId());
            if (webhook.isEmpty() || !webhook.get().isActive()) {
                // Mark as failed permanently
                log.setSuccess(false);
                log.setNextRetryAt(null);
                deliveryLogRepository.save(log);
                continue;
            }
            deliveryService.deliver(webhook.get(), log.getEventType(),
                    log.getPayload(), log.getAttemptNumber() + 1);
        }
    }

    /**
     * Returns the Instant at which the next retry should be attempted.
     * attemptNumber is 1-indexed (attempt 1 = first failure).
     */
    public static Instant nextRetryTime(int attemptNumber) {
        int delayIdx = Math.min(attemptNumber, RETRY_DELAYS_SECONDS.length - 1);
        int delaySec = RETRY_DELAYS_SECONDS[delayIdx];
        return Instant.now().plusSeconds(delaySec);
    }
}
