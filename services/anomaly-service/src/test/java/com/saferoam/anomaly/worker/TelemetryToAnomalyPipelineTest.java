package com.saferoam.anomaly.worker;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.saferoam.anomaly.cache.AnomalyCacheService;
import com.saferoam.anomaly.entity.AnomalyEvent;
import com.saferoam.anomaly.entity.readmodel.LocationSignalReadModel;
import com.saferoam.anomaly.entity.readmodel.SessionReadModel;
import com.saferoam.anomaly.entity.readmodel.ZoneReadModel;
import com.saferoam.anomaly.enums.AnomalyType;
import com.saferoam.anomaly.enums.EntityType;
import com.saferoam.anomaly.enums.Severity;
import com.saferoam.anomaly.metrics.AnomalyMetrics;
import com.saferoam.anomaly.queue.MessagePublisher;
import com.saferoam.anomaly.queue.kafka.KafkaSignalConsumer;
import com.saferoam.anomaly.queue.model.AnomalyCreatedPayload;
import com.saferoam.anomaly.queue.model.EventEnvelope;
import com.saferoam.anomaly.queue.model.JourneyLifecyclePayload;
import com.saferoam.anomaly.queue.model.ZoneFlaggedPayload;
import com.saferoam.anomaly.readmodel.ReadModelProjector;
import com.saferoam.anomaly.repository.AnomalyEventRepository;
import com.saferoam.anomaly.repository.readmodel.LocationSignalReadModelRepository;
import com.saferoam.anomaly.repository.readmodel.SessionReadModelRepository;
import com.saferoam.anomaly.repository.readmodel.ZoneReadModelRepository;
import com.saferoam.anomaly.risk.RiskScoreCalculator;
import com.saferoam.anomaly.rules.RuleMatch;
import com.saferoam.anomaly.rules.RulesEngine;
import com.saferoam.anomaly.scoring.ScoringResult;
import com.saferoam.anomaly.scoring.StubMlScoringClient;
import com.saferoam.anomaly.webhook.WebhookDeliveryService;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class TelemetryToAnomalyPipelineTest {

    private final ObjectMapper objectMapper = new ObjectMapper()
            .registerModule(new JavaTimeModule())
            .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);

    @Test
    @SuppressWarnings("unchecked")
    void telemetryEnvelopeUpdatesReadModelsAndPublishesCanonicalStubLabeledAnomalyEvent() throws Exception {
        SessionReadModelRepository sessionRepo = mock(SessionReadModelRepository.class);
        LocationSignalReadModelRepository signalRepo = mock(LocationSignalReadModelRepository.class);
        ZoneReadModelRepository zoneRepo = mock(ZoneReadModelRepository.class);
        when(sessionRepo.findById("sess-1")).thenReturn(Optional.empty());
        when(signalRepo.existsByEventId("evt-1")).thenReturn(false);

        ReadModelProjector projector = new ReadModelProjector(sessionRepo, signalRepo, zoneRepo, objectMapper);

        RulesEngine rulesEngine = mock(RulesEngine.class);
        when(rulesEngine.evaluate(any(), eq(EntityType.USER)))
                .thenReturn(List.of(new RuleMatch(
                        UUID.randomUUID(),
                        "Route Deviation Detector",
                        AnomalyType.ROUTE_DEVIATION,
                        Severity.HIGH,
                        120)));

        StubMlScoringClient stubScoring = new StubMlScoringClient();
        AnomalyCacheService cacheService = mock(AnomalyCacheService.class);
        when(cacheService.acquireDedupLock(eq("user-1"), eq("ROUTE_DEVIATION"), anyLong())).thenReturn(true);

        UUID savedAnomalyId = UUID.fromString("11111111-1111-4111-8111-111111111111");
        AnomalyEventRepository anomalyRepo = mock(AnomalyEventRepository.class);
        when(anomalyRepo.save(any(AnomalyEvent.class))).thenAnswer(inv -> {
            AnomalyEvent e = inv.getArgument(0);
            e.setId(savedAnomalyId);
            return e;
        });

        MessagePublisher publisher = mock(MessagePublisher.class);
        WebhookDeliveryService webhooks = mock(WebhookDeliveryService.class);
        RiskScoreCalculator riskCalculator = mock(RiskScoreCalculator.class);
        AnomalyMetrics metrics = mock(AnomalyMetrics.class);

        AnomalyProcessor processor = new AnomalyProcessor(
                rulesEngine,
                stubScoring,
                cacheService,
                anomalyRepo,
                publisher,
                webhooks,
                riskCalculator,
                metrics,
                objectMapper);

        KafkaSignalConsumer consumer = new KafkaSignalConsumer(projector, processor, objectMapper);

        String telemetryJson = """
            {
              "eventId": "evt-1",
              "eventType": "location.ping",
              "schemaVersion": "1.0",
              "sourceService": "journey-service",
              "occurredAt": "2026-12-25T20:00:00Z",
              "idempotencyKey": "ping-1",
              "traceparent": "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
              "partitionKey": "sess-1",
              "payload": {
                "sessionId": "sess-1",
                "userId": "user-1",
                "clientPlatform": "android",
                "lat": 12.9716,
                "lng": 77.5946,
                "accuracyMeters": 8.0,
                "speedMps": 45.0,
                "headingDeg": 180.0,
                "expectedEndAtEpochS": 1798230000,
                "isSnoozed": false,
                "isAtKnownStop": false,
                "capturedAt": "2026-12-25T20:00:00Z"
              }
            }
            """;

        consumer.handleRawSignal(telemetryJson);

        verify(signalRepo).save(any(LocationSignalReadModel.class));
        verify(sessionRepo).save(any(SessionReadModel.class));

        ArgumentCaptor<AnomalyEvent> savedCaptor = ArgumentCaptor.forClass(AnomalyEvent.class);
        verify(anomalyRepo).save(savedCaptor.capture());
        AnomalyEvent persisted = savedCaptor.getValue();
        assertThat(persisted.getConfidence()).isZero();
        assertThat(persisted.getMetadata().path("scoring").path("isStub").asBoolean()).isTrue();
        assertThat(persisted.getMetadata().path("scoring").path("scoringMode").asText()).isEqualTo(ScoringResult.MODE_STUB);
        assertThat(persisted.getMetadata().path("scoring").path("modelName").asText()).isEqualTo(ScoringResult.MODEL_STUB_HEURISTIC);

        ArgumentCaptor<Object> publishedCaptor = ArgumentCaptor.forClass(Object.class);
        verify(publisher).publish(eq("anomaly.created"), eq("sess-1"), publishedCaptor.capture());
        EventEnvelope<AnomalyCreatedPayload> envelope = (EventEnvelope<AnomalyCreatedPayload>) publishedCaptor.getValue();
        assertThat(envelope.eventType()).isEqualTo("anomaly.created");
        assertThat(envelope.schemaVersion()).isEqualTo("1.0");
        assertThat(envelope.sourceService()).isEqualTo("anomaly-service");
        assertThat(envelope.idempotencyKey()).isEqualTo("anomaly:" + savedAnomalyId);
        assertThat(envelope.payload().anomalyId()).isEqualTo(savedAnomalyId.toString());
        assertThat(envelope.payload().sessionId()).isEqualTo("sess-1");
        assertThat(envelope.payload().userId()).isEqualTo("user-1");
        assertThat(envelope.payload().alertType()).isEqualTo("off_route");
        assertThat(envelope.payload().severity()).isEqualTo("high");
        assertThat(envelope.payload().lastLat()).isEqualTo(12.9716);
        assertThat(envelope.payload().lastLng()).isEqualTo(77.5946);

        verify(metrics).incrementCreated(AnomalyType.ROUTE_DEVIATION, Severity.HIGH, ScoringResult.MODE_STUB);
    }

    @Test
    void lifecycleAndZoneFlaggedEventsUpdateOwnedReadModels() {
        SessionReadModelRepository sessionRepo = mock(SessionReadModelRepository.class);
        LocationSignalReadModelRepository signalRepo = mock(LocationSignalReadModelRepository.class);
        ZoneReadModelRepository zoneRepo = mock(ZoneReadModelRepository.class);
        when(sessionRepo.findById("sess-2")).thenReturn(Optional.empty());
        when(zoneRepo.findById("zone-1")).thenReturn(Optional.empty());

        ReadModelProjector projector = new ReadModelProjector(sessionRepo, signalRepo, zoneRepo, objectMapper);

        projector.projectJourneyLifecycle(new EventEnvelope<>(
                "evt-lc-1",
                "journey.started",
                "1.0",
                "journey-service",
                "2026-12-25T20:00:00Z",
                "lc-1",
                null,
                "sess-2",
                new JourneyLifecyclePayload("sess-2", "user-2", "started", "2026-12-25T21:00:00Z", "Home", "2026-12-25T20:00:00Z")));

        ArgumentCaptor<SessionReadModel> sessionCaptor = ArgumentCaptor.forClass(SessionReadModel.class);
        verify(sessionRepo).save(sessionCaptor.capture());
        assertThat(sessionCaptor.getValue().getStatus()).isEqualTo("active");
        assertThat(sessionCaptor.getValue().getDestAddress()).isEqualTo("Home");

        projector.projectZoneFlagged(new EventEnvelope<>(
                "evt-z-1",
                "zone.flagged",
                "1.0",
                "community-service",
                "2026-12-25T20:05:00Z",
                "zf-1",
                null,
                "zone-1",
                new ZoneFlaggedPayload("zone-1", "user-2")));

        ArgumentCaptor<ZoneReadModel> zoneCaptor = ArgumentCaptor.forClass(ZoneReadModel.class);
        verify(zoneRepo).save(zoneCaptor.capture());
        assertThat(zoneCaptor.getValue().getZoneId()).isEqualTo("zone-1");
        assertThat(zoneCaptor.getValue().getFlagCount()).isEqualTo(1);
    }
}
