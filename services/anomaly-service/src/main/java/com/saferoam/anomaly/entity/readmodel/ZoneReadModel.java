package com.saferoam.anomaly.entity.readmodel;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;

/**
 * Owned Kafka read model for community zone flags consumed from {@code community.zone_flagged}.
 * Stores only the fields actually emitted by community-service today.
 */
@Entity
@Table(name = "zone_read_model")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ZoneReadModel {

    @Id
    @Column(name = "zone_id", nullable = false, length = 128)
    private String zoneId;

    @Column(name = "flag_count", nullable = false)
    private int flagCount;

    @Column(name = "last_flagged_by_user_id", length = 128)
    private String lastFlaggedByUserId;

    @Column(name = "last_flagged_at")
    private Instant lastFlaggedAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
}
