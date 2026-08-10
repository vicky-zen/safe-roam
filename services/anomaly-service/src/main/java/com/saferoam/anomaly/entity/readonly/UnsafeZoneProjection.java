package com.saferoam.anomaly.entity.readonly;

import jakarta.persistence.*;
import lombok.Getter;
import org.hibernate.annotations.Immutable;

import java.math.BigDecimal;

/**
 * Read-only projection of the Node.js `unsafe_zones` table.
 * Used by HIGH_RISK_ZONE_ENTRY anomaly detection.
 */
@Entity
@Immutable
@Table(name = "unsafe_zones")
@Getter
public class UnsafeZoneProjection {

    @Id
    @Column(name = "id", updatable = false, nullable = false, columnDefinition = "uuid")
    private String id;

    @Column(name = "lat", precision = 10, scale = 8)
    private BigDecimal lat;

    @Column(name = "lng", precision = 11, scale = 8)
    private BigDecimal lng;

    @Column(name = "radius_meters")
    private int radiusMeters;

    @Column(name = "category", length = 30)
    private String category;

    @Column(name = "is_active")
    private boolean isActive;

    @Column(name = "vote_count")
    private int voteCount;

    @Column(name = "verification_status", length = 20)
    private String verificationStatus;

    protected UnsafeZoneProjection() {}
}
