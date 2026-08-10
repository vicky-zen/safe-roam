package com.saferoam.anomaly.entity.readonly;

import jakarta.persistence.*;
import lombok.Getter;
import org.hibernate.annotations.Immutable;

import java.time.Instant;

/**
 * Read-only projection of the Node.js `travel_sessions` table.
 * The anomaly engine reads this every cycle to check session status,
 * snoozedUntil, and SOS state.
 */
@Entity
@Immutable
@Table(name = "travel_sessions")
@Getter
public class TravelSessionProjection {

    @Id
    @Column(name = "id", updatable = false, nullable = false, columnDefinition = "uuid")
    private String id;

    @Column(name = "user_id", columnDefinition = "uuid")
    private String userId;

    @Column(name = "route_id", columnDefinition = "uuid")
    private String routeId;

    @Column(name = "status", length = 20)
    private String status;

    @Column(name = "snoozed_until")
    private Instant snoozedUntil;

    @Column(name = "transport_mode", length = 20)
    private String transportMode;

    @Column(name = "sos_triggered")
    private boolean sosTriggered;

    @Column(name = "sos_triggered_at")
    private Instant sosTriggeredAt;

    @Column(name = "escalation_level")
    private int escalationLevel;

    @Column(name = "started_at")
    private Instant startedAt;

    @Column(name = "expected_end_at")
    private Instant expectedEndAt;

    @Column(name = "ended_at")
    private Instant endedAt;

    @Column(name = "last_ping_at")
    private Instant lastPingAt;

    protected TravelSessionProjection() {}
}
