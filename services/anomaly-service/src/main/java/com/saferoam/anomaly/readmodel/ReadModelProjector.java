package com.saferoam.anomaly.readmodel;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.saferoam.anomaly.entity.readmodel.LocationSignalReadModel;
import com.saferoam.anomaly.entity.readmodel.SessionReadModel;
import com.saferoam.anomaly.entity.readmodel.ZoneReadModel;
import com.saferoam.anomaly.queue.model.EventEnvelope;
import com.saferoam.anomaly.queue.model.JourneyLifecyclePayload;
import com.saferoam.anomaly.queue.model.LocationSignalPayload;
import com.saferoam.anomaly.queue.model.SignalMessage;
import com.saferoam.anomaly.queue.model.ZoneFlaggedPayload;
import com.saferoam.anomaly.repository.readmodel.LocationSignalReadModelRepository;
import com.saferoam.anomaly.repository.readmodel.SessionReadModelRepository;
import com.saferoam.anomaly.repository.readmodel.ZoneReadModelRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.util.Optional;

/**
 * Projects Kafka events from Node microservices into anomaly-service's owned read-model tables.
 * Replaces legacy direct JPA projections onto Node-owned tables.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class ReadModelProjector {

    private final SessionReadModelRepository sessionRepository;
    private final LocationSignalReadModelRepository signalRepository;
    private final ZoneReadModelRepository zoneRepository;
    private final ObjectMapper objectMapper;

    /**
     * Projects a {@code location.signals} envelope into both {@code location_signal_read_model}
     * and {@code session_read_model}, and builds a {@link SignalMessage} for the rules pipeline.
     *
     * @return enriched {@link SignalMessage}, or empty if payload is invalid/missing required fields
     */
    @Transactional
    public Optional<SignalMessage> projectLocationSignal(EventEnvelope<LocationSignalPayload> envelope) {
        if (envelope == null || envelope.payload() == null) {
            return Optional.empty();
        }
        LocationSignalPayload payload = envelope.payload();
        if (isBlank(payload.sessionId()) || isBlank(payload.userId())
                || payload.lat() == null || payload.lng() == null) {
            log.warn("Skipping invalid location.signals payload: eventId={}", envelope.eventId());
            return Optional.empty();
        }

        Instant capturedAt = parseInstantOrNow(payload.capturedAt(), envelope.occurredAt());
        Instant now = Instant.now();

        // Capture previous ping timestamp before updating session_read_model so inactivity rules can evaluate.
        Optional<SessionReadModel> existingSession = sessionRepository.findById(payload.sessionId());
        Long secondsSinceLastPing = existingSession
                .map(SessionReadModel::getLastPingAt)
                .filter(prev -> !capturedAt.isBefore(prev))
                .map(prev -> Duration.between(prev, capturedAt).getSeconds())
                .orElse(null);

        String eventId = !isBlank(envelope.eventId()) ? envelope.eventId() : envelope.idempotencyKey();
        if (!isBlank(eventId) && !signalRepository.existsByEventId(eventId)) {
            LocationSignalReadModel row = LocationSignalReadModel.builder()
                    .eventId(eventId)
                    .sessionId(payload.sessionId())
                    .userId(payload.userId())
                    .clientPlatform(payload.clientPlatform())
                    .lat(payload.lat())
                    .lng(payload.lng())
                    .accuracyMeters(payload.accuracyMeters())
                    .speedMps(payload.speedMps())
                    .headingDeg(payload.headingDeg())
                    .expectedEndAtEpochS(payload.expectedEndAtEpochS())
                    .isSnoozed(Boolean.TRUE.equals(payload.isSnoozed()))
                    .isAtKnownStop(Boolean.TRUE.equals(payload.isAtKnownStop()))
                    .capturedAt(capturedAt)
                    .receivedAt(now)
                    .build();
            signalRepository.save(row);
        }

        SessionReadModel session = existingSession.orElseGet(() -> SessionReadModel.builder()
                .sessionId(payload.sessionId())
                .userId(payload.userId())
                .status("active")
                .sosTriggered(false)
                .lastEventAt(capturedAt)
                .updatedAt(now)
                .build());

        session.setUserId(payload.userId());
        if (session.getStatus() == null || session.getStatus().isBlank()) {
            session.setStatus("active");
        }
        if (!isBlank(payload.clientPlatform())) {
            session.setClientPlatform(payload.clientPlatform());
        }
        if (payload.expectedEndAtEpochS() != null) {
            session.setExpectedEndAt(Instant.ofEpochSecond(payload.expectedEndAtEpochS()));
        }
        session.setSnoozed(Boolean.TRUE.equals(payload.isSnoozed()));
        session.setAtKnownStop(Boolean.TRUE.equals(payload.isAtKnownStop()));
        session.setLastLat(payload.lat());
        session.setLastLng(payload.lng());
        session.setLastAccuracyMeters(payload.accuracyMeters());
        session.setLastSpeedMps(payload.speedMps());
        session.setLastHeadingDeg(payload.headingDeg());
        session.setLastPingAt(capturedAt);
        session.setLastEventAt(capturedAt);
        session.setUpdatedAt(now);
        sessionRepository.save(session);

        return Optional.of(toSignalMessage(envelope, payload, capturedAt, secondsSinceLastPing));
    }

    /**
     * Projects a {@code journey.lifecycle} envelope into {@code session_read_model}.
     */
    @Transactional
    public void projectJourneyLifecycle(EventEnvelope<JourneyLifecyclePayload> envelope) {
        if (envelope == null || envelope.payload() == null) {
            return;
        }
        JourneyLifecyclePayload payload = envelope.payload();
        if (isBlank(payload.sessionId()) || isBlank(payload.userId()) || isBlank(payload.action())) {
            log.warn("Skipping invalid journey.lifecycle payload: eventId={}", envelope.eventId());
            return;
        }

        Instant occurredAt = parseInstantOrNow(payload.occurredAt(), envelope.occurredAt());
        Instant now = Instant.now();

        SessionReadModel session = sessionRepository.findById(payload.sessionId())
                .orElseGet(() -> SessionReadModel.builder()
                        .sessionId(payload.sessionId())
                        .userId(payload.userId())
                        .status("active")
                        .sosTriggered(false)
                        .lastEventAt(occurredAt)
                        .updatedAt(now)
                        .build());

        session.setUserId(payload.userId());
        if (!isBlank(payload.expectedEndAt())) {
            session.setExpectedEndAt(parseInstantOrNull(payload.expectedEndAt()));
        }
        if (payload.destAddress() != null) {
            session.setDestAddress(payload.destAddress());
        }

        switch (payload.action().toLowerCase()) {
            case "started" -> session.setStatus("active");
            case "ended" -> session.setStatus("ended");
            case "snoozed" -> session.setSnoozed(true);
            case "sos_triggered" -> session.setSosTriggered(true);
            default -> log.debug("Unhandled journey.lifecycle action={} sessionId={}",
                    payload.action(), payload.sessionId());
        }

        session.setLastEventAt(occurredAt);
        session.setUpdatedAt(now);
        sessionRepository.save(session);
    }

    /**
     * Projects a {@code community.zone_flagged} envelope into {@code zone_read_model}.
     */
    @Transactional
    public void projectZoneFlagged(EventEnvelope<ZoneFlaggedPayload> envelope) {
        if (envelope == null || envelope.payload() == null) {
            return;
        }
        ZoneFlaggedPayload payload = envelope.payload();
        if (isBlank(payload.zoneId())) {
            log.warn("Skipping invalid community.zone_flagged payload: eventId={}", envelope.eventId());
            return;
        }

        Instant occurredAt = parseInstantOrNow(envelope.occurredAt(), null);
        Instant now = Instant.now();

        ZoneReadModel zone = zoneRepository.findById(payload.zoneId())
                .orElseGet(() -> ZoneReadModel.builder()
                        .zoneId(payload.zoneId())
                        .flagCount(0)
                        .updatedAt(now)
                        .build());

        zone.setFlagCount(zone.getFlagCount() + 1);
        if (!isBlank(payload.flaggedByUserId())) {
            zone.setLastFlaggedByUserId(payload.flaggedByUserId());
        }
        zone.setLastFlaggedAt(occurredAt);
        zone.setUpdatedAt(now);
        zoneRepository.save(zone);
    }

    private SignalMessage toSignalMessage(
            EventEnvelope<LocationSignalPayload> envelope,
            LocationSignalPayload payload,
            Instant capturedAt,
            Long secondsSinceLastPing) {
        ObjectNode location = objectMapper.createObjectNode();
        location.put("lat", payload.lat());
        location.put("lng", payload.lng());
        if (payload.accuracyMeters() != null) {
            location.put("accuracyMeters", payload.accuracyMeters());
        }
        if (payload.headingDeg() != null) {
            location.put("headingDeg", payload.headingDeg());
        }

        ObjectNode sensorData = objectMapper.createObjectNode();
        if (payload.speedMps() != null) {
            sensorData.put("speedMps", payload.speedMps());
            sensorData.put("speedKmh", payload.speedMps() * 3.6);
        }

        ObjectNode metadata = objectMapper.createObjectNode();
        metadata.put("sessionId", payload.sessionId());
        metadata.put("userId", payload.userId());
        if (!isBlank(payload.clientPlatform())) {
            metadata.put("clientPlatform", payload.clientPlatform());
        }
        if (payload.speedMps() != null) {
            metadata.put("speedMps", payload.speedMps());
            metadata.put("speedKmh", payload.speedMps() * 3.6);
        }
        if (payload.expectedEndAtEpochS() != null) {
            metadata.put("expectedEndAtEpochS", payload.expectedEndAtEpochS());
        }
        metadata.put("isSnoozed", Boolean.TRUE.equals(payload.isSnoozed()));
        metadata.put("isAtKnownStop", Boolean.TRUE.equals(payload.isAtKnownStop()));
        if (secondsSinceLastPing != null) {
            metadata.put("secondsSinceLastPing", secondsSinceLastPing);
        }
        if (!isBlank(envelope.eventId())) {
            metadata.put("eventId", envelope.eventId());
        }
        if (!isBlank(envelope.traceparent())) {
            metadata.put("traceparent", envelope.traceparent());
        }

        return new SignalMessage(
                payload.userId(),
                "USER",
                capturedAt,
                location,
                sensorData,
                metadata);
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }

    private static Instant parseInstantOrNull(String raw) {
        if (isBlank(raw)) {
            return null;
        }
        try {
            return Instant.parse(raw.trim());
        } catch (Exception e) {
            return null;
        }
    }

    private static Instant parseInstantOrNow(String primary, String fallback) {
        Instant parsed = parseInstantOrNull(primary);
        if (parsed != null) {
            return parsed;
        }
        parsed = parseInstantOrNull(fallback);
        return parsed != null ? parsed : Instant.now();
    }
}
