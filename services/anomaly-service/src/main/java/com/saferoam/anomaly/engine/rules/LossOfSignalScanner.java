package com.saferoam.anomaly.engine.rules;

import com.saferoam.anomaly.client.NodeApiClient;
import com.saferoam.anomaly.dto.AnomalyRequest;
import com.saferoam.anomaly.dto.SessionContext;
import com.saferoam.anomaly.engine.AnomalyResult;
import com.saferoam.anomaly.engine.SessionRule;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

@Component
@EnableScheduling
public class LossOfSignalScanner implements SessionRule {

    private static final Logger log = LoggerFactory.getLogger(LossOfSignalScanner.class);
    private final NodeApiClient nodeApiClient;
    private final Clock clock;
    
    // Threshold: 5+ minutes without ping
    private static final long SILENCE_THRESHOLD_SECONDS = 300;

    @Autowired
    public LossOfSignalScanner(NodeApiClient nodeApiClient) {
        this(nodeApiClient, Clock.systemUTC());
    }

    LossOfSignalScanner(NodeApiClient nodeApiClient, Clock clock) {
        this.nodeApiClient = nodeApiClient;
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

    // Runs every minute
    @Scheduled(fixedRate = 60000)
    public void scanForLostSignals() {
        // Fetch active sessions from Node.js (Option A logic implementation)
        try {
            List<SessionContext> activeSessions = nodeApiClient.fetchActiveSessions();
            
            for (SessionContext context : activeSessions) {
                String sessionId = context.getSessionId();
                String userId = context.getUserId();
                
                if (sessionId == null || userId == null) {
                    continue; // Skip invalid context
                }
                
                Optional<AnomalyResult> resultOpt = evaluate(context, sessionId, userId);
                
                if (resultOpt.isPresent()) {
                    AnomalyResult result = resultOpt.get();
                    AnomalyRequest request = AnomalyRequest.builder()
                            .sessionId(sessionId)
                            .userId(userId)
                            .alertType(result.getAlertType())
                            .severity(result.getSeverity())
                            .severityScore(result.getSeverityScore())
                            .lastLat(context.getLastPing() != null ? context.getLastPing().getLat() : 0.0)
                            .lastLng(context.getLastPing() != null ? context.getLastPing().getLng() : 0.0)
                            .idempotencyKey(sessionId + ":ping_silence:" + (Instant.now(clock).getEpochSecond() / 60))
                            .build();
                            
                    nodeApiClient.triggerAnomaly(request);
                }
            }
        } catch (Exception e) {
            log.error("Failed to scan active sessions", e);
        }
    }
}
