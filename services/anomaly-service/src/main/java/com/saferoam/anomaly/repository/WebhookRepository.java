package com.saferoam.anomaly.repository;

import com.saferoam.anomaly.entity.Webhook;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface WebhookRepository extends JpaRepository<Webhook, UUID> {
    List<Webhook> findByActiveTrue();
    List<Webhook> findByActiveTrueAndEventsContaining(String eventType);
}
