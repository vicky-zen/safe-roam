package com.saferoam.anomaly.entity;

import com.fasterxml.jackson.databind.JsonNode;
import com.saferoam.anomaly.enums.AnomalyType;
import com.saferoam.anomaly.enums.Severity;
import io.hypersistence.utils.hibernate.type.json.JsonBinaryType;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.Type;
import org.hibernate.annotations.UuidGenerator;

import java.time.Instant;
import java.util.UUID;

/**
 * A detection rule evaluated by the RulesEngine on each incoming signal.
 *
 * conditions — JSONB array of condition objects:
 * [{"field":"metadata.speedKmh","operator":"gt","value":150,"windowSeconds":30}]
 *
 * entityTypes — JSONB array of EntityType strings this rule applies to.
 */
@Entity
@Table(name = "rules")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Rule {

    @Id
    @GeneratedValue
    @UuidGenerator
    @Column(name = "id", updatable = false, nullable = false)
    private UUID id;

    @Column(name = "name", nullable = false, unique = true, length = 255)
    private String name;

    @Column(name = "description", columnDefinition = "TEXT")
    private String description;

    @Enumerated(EnumType.STRING)
    @Column(name = "anomaly_type", nullable = false, length = 80)
    private AnomalyType anomalyType;

    @Type(JsonBinaryType.class)
    @Column(name = "conditions", nullable = false, columnDefinition = "jsonb")
    private JsonNode conditions;

    @Enumerated(EnumType.STRING)
    @Column(name = "severity", nullable = false, length = 20)
    @Builder.Default
    private Severity severity = Severity.MEDIUM;

    @Column(name = "enabled", nullable = false)
    @Builder.Default
    private boolean enabled = true;

    @Column(name = "cooldown_seconds", nullable = false)
    @Builder.Default
    private int cooldownSeconds = 60;

    @Type(JsonBinaryType.class)
    @Column(name = "entity_types", nullable = false, columnDefinition = "jsonb")
    private JsonNode entityTypes;

    @Column(name = "priority", nullable = false)
    @Builder.Default
    private int priority = 100;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @PrePersist
    protected void onCreate() {
        Instant now = Instant.now();
        if (createdAt == null) createdAt = now;
        updatedAt = now;
    }

    @PreUpdate
    protected void onUpdate() {
        updatedAt = Instant.now();
    }
}
