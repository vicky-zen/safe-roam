package com.saferoam.anomaly.engine.rules;

import com.saferoam.anomaly.client.NodeApiClient;
import com.saferoam.anomaly.dto.AnomalyRequest;
import com.saferoam.anomaly.dto.LocationPing;
import com.saferoam.anomaly.dto.SessionContext;
import com.saferoam.anomaly.engine.AnomalyResult;
import com.saferoam.anomaly.engine.SessionRule;
import com.saferoam.anomaly.entity.readmodel.SessionReadModel;
import com.saferoam.anomaly.repository.readmodel.SessionReadModelRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

@Component
@EnableScheduling
public class LossOfSignalScanner implements SessionRule {

    private static final Logger log = LoggerFactory.getLogger(LossOfSignalScanner.class);
    private final NodeApiClient nodeApiClient;
    private final LateArrivalRule lateArrivalRule;
    private final SessionReadModelRepository sessionReadModelRepository;
    private final Clock clock;

    // Threshold: 5+ minutes without ping
    private static final long SILENCE_THRESHOLD_SECONDS = 300;

    @Autowired
    public LossOfSignalScanner(
            NodeApiClient nodeApiClient,
            LateArrivalRule lateArrivalRule,
            @Autowired(required = false) SessionReadModelRepository sessionReadModelRepository) {
        this(nodeApiClient, lateArrivalRule, sessionReadModelRepository, Clock.systemUTC());
    }

    public LossOfSignalScanner(NodeApiClient nodeApiClient, LateArrivalRule lateArrivalRule) {
        this(nodeApiClient, lateArrivalRule, null, Clock.systemUTC());
    }

    public LossOfSignalScanner(NodeApiClient nodeApiClient) {
        this(nodeApiClient, new LateArrivalRule(), null, Clock.systemUTC());
    }

    LossOfSignalScanner(NodeApiClient nodeApiClient, Clock clock) {
        this(nodeApiClient, new LateArrivalRule(clock), null, clock);
    }

    LossOfSignalScanner(NodeApiClient nodeApiClient, LateArrivalRule lateArrivalRule, Clock clock) {
        this(nodeApiClient, lateArrivalRule, null, clock);
    }

    LossOfSignalScanner(
            NodeApiClient nodeApiClient,
            LateArrivalRule lateArrivalRule,
            SessionReadModelRepository sessionReadModelRepository,
            Clock clock) {
        this.nodeApiClient = nodeApiClient;
        this.lateArrivalRule = lateArrivalRule;
        this.sessionReadModelRepository = sessionReadModelRepository;
        this.clock = clock;
    }

    @Override
    public Optional<AnomalyResult> evaluate(SessionContext context, String sessionId, String userId) {
        if (context == null || context.getLastPingAt() == null || context.isSnoozed() || context.isAtKnownStop()) {
            return Optional.empty();
        }

        long now = Instant.now(clock).getEpochSecond();
        long lastPing = context.getLastPingAt();

        long threshold = "ios_pwa".equals(context.getClientPlatform()) ? 180 : SILENCE_THRESHOLD_SECONDS;
        if ((now - lastPing) >= threshold) {
            return Optional.of(AnomalyResult.builder()
                    .alertType("ping_silence")
                    .severity("medium")
                    .severityScore(60)
                    .build());
        }

        return Optional.empty();
    }

    // Runs every minute for both loss-of-signal and late-arrival detection
    @Scheduled(fixedRate = 60000)
    public void scanForLostSignals() {
        try {
            List<SessionContext> activeSessions = loadActiveSessions();
            long minuteBucket = Instant.now(clock).getEpochSecond() / 60;

            for (SessionContext context : activeSessions) {
                String sessionId = context.getSessionId();
                String userId = context.getUserId();

                if (sessionId == null || userId == null) {
                    continue;
                }

                evaluate(context, sessionId, userId).ifPresent(result ->
                        dispatchScheduledAnomaly(context, sessionId, userId, result, minuteBucket));

                lateArrivalRule.evaluate(context, sessionId, userId).ifPresent(result ->
                        dispatchScheduledAnomaly(context, sessionId, userId, result, minuteBucket));
            }
        } catch (Exception e) {
            log.error("Failed to scan active sessions", e);
        }
    }

    private List<SessionContext> loadActiveSessions() {
        if (sessionReadModelRepository != null) {
            List<SessionReadModel> rows = sessionReadModelRepository.findByStatus("active");
            if (!rows.isEmpty()) {
                return rows.stream().map(LossOfSignalScanner::toSessionContext).toList();
            }
        }
        return nodeApiClient != null ? nodeApiClient.fetchActiveSessions() : List.of();
    }

    static SessionContext toSessionContext(SessionReadModel row) {
        LocationPing lastPing = null;
        if (row.getLastLat() != null && row.getLastLng() != null) {
            lastPing = LocationPing.builder()
                    .sessionId(row.getSessionId())
                    .userId(row.getUserId())
                    .lat(row.getLastLat())
                    .lng(row.getLastLng())
                    .accuracy(row.getLastAccuracyMeters())
                    .speed(row.getLastSpeedMps())
                    .heading(row.getLastHeadingDeg())
                    .timestamp(row.getLastPingAt() != null ? row.getLastPingAt().getEpochSecond() : null)
                    .build();
        }
        return SessionContext.builder()
                .sessionId(row.getSessionId())
                .userId(row.getUserId())
                .clientPlatform(row.getClientPlatform())
                .expectedEndAt(row.getExpectedEndAt() != null ? row.getExpectedEndAt().getEpochSecond() : null)
                .lastPingAt(row.getLastPingAt() != null ? row.getLastPingAt().getEpochSecond() : null)
                .lastPing(lastPing)
                .isSnoozed(row.isSnoozed())
                .atKnownStop(row.isAtKnownStop())
                .build();
    }

    private void dispatchScheduledAnomaly(
            SessionContext context,
            String sessionId,
            String userId,
            AnomalyResult result,
            long minuteBucket) {
        AnomalyRequest request = AnomalyRequest.builder()
                .sessionId(sessionId)
                .userId(userId)
                .alertType(result.getAlertType())
                .severity(result.getSeverity())
                .severityScore(result.getSeverityScore())
                .lastLat(context.getLastPing() != null ? context.getLastPing().getLat() : null)
                .lastLng(context.getLastPing() != null ? context.getLastPing().getLng() : null)
                .idempotencyKey(sessionId + ":" + result.getAlertType() + ":" + minuteBucket)
                .build();

        nodeApiClient.triggerAnomaly(request);
    }
}
