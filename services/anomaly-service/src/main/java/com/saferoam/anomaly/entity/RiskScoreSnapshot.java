package com.saferoam.anomaly.entity;

import com.fasterxml.jackson.databind.JsonNode;
import com.saferoam.anomaly.enums.EntityType;
import io.hypersistence.utils.hibernate.type.json.JsonBinaryType;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.Type;
import org.hibernate.annotations.UuidGenerator;

import java.time.Instant;
import java.util.UUID;

/**
 * Point-in-time risk score snapshot for an entity.
 * Used for trend analysis and current risk lookups.
 */
@Entity
@Table(name = "risk_score_snapshots")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class RiskScoreSnapshot {

    @Id
    @GeneratedValue
    @UuidGenerator
    @Column(name = "id", updatable = false, nullable = false)
    private UUID id;

    @Column(name = "entity_id", nullable = false, length = 255)
    private String entityId;

    @Enumerated(EnumType.STRING)
    @Column(name = "entity_type", nullable = false, length = 50)
    private EntityType entityType;

    @Column(name = "risk_score", nullable = false)
    private int riskScore;

    @Type(JsonBinaryType.class)
    @Column(name = "breakdown", nullable = false, columnDefinition = "jsonb")
    private JsonNode breakdown;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @PrePersist
    protected void onCreate() {
        if (createdAt == null) createdAt = Instant.now();
    }
}
