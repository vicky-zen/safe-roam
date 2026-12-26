package com.saferoam.anomaly.entity.readmodel;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.UuidGenerator;

import java.time.Instant;
import java.util.UUID;

/**
 * Owned Kafka read model storing recent location telemetry consumed from {@code location.signals}.
 * Deduplicated idempotently on {@code event_id}.
 */
@Entity
@Table(name = "location_signal_read_model")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class LocationSignalReadModel {

    @Id
    @GeneratedValue
    @UuidGenerator
    @Column(name = "id", updatable = false, nullable = false)
    private UUID id;

    @Column(name = "event_id", nullable = false, unique = true, length = 128)
    private String eventId;

    @Column(name = "session_id", nullable = false, length = 128)
    private String sessionId;

    @Column(name = "user_id", nullable = false, length = 128)
    private String userId;

    @Column(name = "client_platform", length = 32)
    private String clientPlatform;

    @Column(name = "lat", nullable = false)
    private double lat;

    @Column(name = "lng", nullable = false)
    private double lng;

    @Column(name = "accuracy_meters")
    private Double accuracyMeters;

    @Column(name = "speed_mps")
    private Double speedMps;

    @Column(name = "heading_deg")
    private Double headingDeg;

    @Column(name = "expected_end_at_epoch_s")
    private Long expectedEndAtEpochS;

    @Column(name = "is_snoozed", nullable = false)
    private boolean isSnoozed;

    @Column(name = "is_at_known_stop", nullable = false)
    private boolean isAtKnownStop;

    @Column(name = "captured_at", nullable = false)
    private Instant capturedAt;

    @Column(name = "received_at", nullable = false)
    private Instant receivedAt;
}
