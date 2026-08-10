package com.saferoam.anomaly.entity.readonly;

import jakarta.persistence.*;
import lombok.Getter;
import org.hibernate.annotations.Immutable;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * Read-only projection of the Node.js `location_pings` table.
 * High-frequency time-series; read for speed anomaly and route deviation checks.
 */
@Entity
@Immutable
@Table(name = "location_pings")
@Getter
public class LocationPingProjection {

    @Id
    @Column(name = "id", updatable = false, nullable = false)
    private Long id;

    @Column(name = "session_id", columnDefinition = "uuid")
    private String sessionId;

    @Column(name = "lat", precision = 10, scale = 8)
    private BigDecimal lat;

    @Column(name = "lng", precision = 11, scale = 8)
    private BigDecimal lng;

    @Column(name = "speed", precision = 6, scale = 2)
    private BigDecimal speed;

    @Column(name = "accuracy", precision = 6, scale = 2)
    private BigDecimal accuracy;

    @Column(name = "heading", precision = 5, scale = 2)
    private BigDecimal heading;

    @Column(name = "pinged_at")
    private Instant pingedAt;

    protected LocationPingProjection() {}
}
