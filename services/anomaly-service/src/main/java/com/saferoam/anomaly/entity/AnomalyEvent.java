package com.saferoam.anomaly.entity;

import com.fasterxml.jackson.databind.JsonNode;
import com.saferoam.anomaly.enums.AnomalyType;
import com.saferoam.anomaly.enums.EntityType;
import com.saferoam.anomaly.enums.Severity;
import com.saferoam.anomaly.enums.Status;
import io.hypersistence.utils.hibernate.type.json.JsonBinaryType;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.Type;
import org.hibernate.annotations.UuidGenerator;

import java.time.Instant;
import java.util.UUID;

/**
 * Primary anomaly event record.
 *
 * NOTE: TimescaleDB partition key is (id, detected_at) — both are required
 * in the composite PK so Hibernate can reference rows correctly.
 * JPA IdClass handles this.
 */
@Entity
@Table(name = "anomaly_events")
@IdClass(AnomalyEventId.class)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@EqualsAndHashCode(onlyExplicitlyIncluded = true)
public class AnomalyEvent {

    @Id
    @EqualsAndHashCode.Include
    @GeneratedValue
    @UuidGenerator
    @Column(name = "id", updatable = false, nullable = false)
    private UUID id;

    @Id
    @EqualsAndHashCode.Include
    @Column(name = "detected_at", nullable = false)
    private Instant detectedAt;

    @Column(name = "entity_id", nullable = false, length = 255)
    private String entityId;

    @Enumerated(EnumType.STRING)
    @Column(name = "entity_type", nullable = false, length = 50)
    private EntityType entityType;

    @Enumerated(EnumType.STRING)
    @Column(name = "anomaly_type", nullable = false, length = 80)
    private AnomalyType anomalyType;

    @Enumerated(EnumType.STRING)
    @Column(name = "severity", nullable = false, length = 20)
    private Severity severity;

    @Column(name = "confidence")
    private Double confidence;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 30)
    @Builder.Default
    private Status status = Status.OPEN;

    @Column(name = "resolved_at")
    private Instant resolvedAt;

    @Type(JsonBinaryType.class)
    @Column(name = "location", columnDefinition = "jsonb")
    private JsonNode location;

    @Type(JsonBinaryType.class)
    @Column(name = "raw_signal", columnDefinition = "jsonb")
    private JsonNode rawSignal;

    @Type(JsonBinaryType.class)
    @Column(name = "metadata", columnDefinition = "jsonb")
    private JsonNode metadata;

    @Column(name = "trigger_rule", length = 255)
    private String triggerRule;

    @Column(name = "assigned_to", length = 255)
    private String assignedTo;

    @Column(name = "correlation_id", length = 100)
    private String correlationId;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @PrePersist
    protected void onCreate() {
        Instant now = Instant.now();
        if (createdAt == null) createdAt = now;
        if (detectedAt == null) detectedAt = now;
        updatedAt = now;
    }

    @PreUpdate
    protected void onUpdate() {
        updatedAt = Instant.now();
    }
}
