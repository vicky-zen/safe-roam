package com.saferoam.anomaly.repository;

import com.saferoam.anomaly.entity.Webhook;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface WebhookRepository extends JpaRepository<Webhook, UUID> {
    List<Webhook> findByActiveTrue();

    @Query(value = """
        SELECT * FROM webhooks
        WHERE active = true
          AND events @> jsonb_build_array(CAST(:eventType AS text))
        """, nativeQuery = true)
    List<Webhook> findByActiveTrueAndEventsContaining(@Param("eventType") String eventType);
}
