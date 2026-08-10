package com.saferoam.anomaly.repository;

import com.saferoam.anomaly.entity.WebhookDeliveryLog;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Repository
public interface WebhookDeliveryLogRepository extends JpaRepository<WebhookDeliveryLog, UUID> {

    /** Fetch failed deliveries whose retry window has arrived. */
    @Query("""
        SELECT w FROM WebhookDeliveryLog w
        WHERE w.success = false
          AND w.nextRetryAt IS NOT NULL
          AND w.nextRetryAt <= :now
          AND w.attemptNumber < 3
        ORDER BY w.nextRetryAt ASC
        """)
    List<WebhookDeliveryLog> findPendingRetries(@Param("now") Instant now);

    List<WebhookDeliveryLog> findByWebhookIdOrderByCreatedAtDesc(UUID webhookId);
}
