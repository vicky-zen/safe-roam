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
 * Owned Kafka read model for journey session state.
 * Populated from {@code journey.lifecycle} and updated on {@code location.signals}.
 */
@Entity
@Table(name = "session_read_model")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class SessionReadModel {

    @Id
    @Column(name = "session_id", nullable = false, length = 128)
    private String sessionId;

    @Column(name = "user_id", nullable = false, length = 128)
    private String userId;

    @Column(name = "status", nullable = false, length = 32)
    private String status;

    @Column(name = "client_platform", length = 32)
    private String clientPlatform;

    @Column(name = "expected_end_at")
    private Instant expectedEndAt;

    @Column(name = "dest_address", columnDefinition = "TEXT")
    private String destAddress;

    @Column(name = "is_snoozed", nullable = false)
    private boolean isSnoozed;

    @Column(name = "is_at_known_stop", nullable = false)
    private boolean isAtKnownStop;

    @Column(name = "last_lat")
    private Double lastLat;

    @Column(name = "last_lng")
    private Double lastLng;

    @Column(name = "last_accuracy_meters")
    private Double lastAccuracyMeters;

    @Column(name = "last_speed_mps")
    private Double lastSpeedMps;

    @Column(name = "last_heading_deg")
    private Double lastHeadingDeg;

    @Column(name = "last_ping_at")
    private Instant lastPingAt;

    @Column(name = "sos_triggered", nullable = false)
    private boolean sosTriggered;

    @Column(name = "last_event_at", nullable = false)
    private Instant lastEventAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
}
