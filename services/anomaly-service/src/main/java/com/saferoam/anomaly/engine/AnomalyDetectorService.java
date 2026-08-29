package com.saferoam.anomaly.engine;

import com.saferoam.anomaly.client.NodeApiClient;
import com.saferoam.anomaly.dto.AnomalyRequest;
import com.saferoam.anomaly.dto.LocationPing;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Optional;
import java.time.Instant;

@Service
public class AnomalyDetectorService {

    private final List<AnomalyRule> rules;
    private final NodeApiClient nodeApiClient;

    @Autowired
    public AnomalyDetectorService(List<AnomalyRule> rules, NodeApiClient nodeApiClient) {
        this.rules = rules;
        this.nodeApiClient = nodeApiClient;
    }

    public void processPing(LocationPing ping) {
        for (AnomalyRule rule : rules) {
            Optional<AnomalyResult> resultOpt = rule.evaluate(ping);
            if (resultOpt.isPresent()) {
                AnomalyResult result = resultOpt.get();
                
                AnomalyRequest request = AnomalyRequest.builder()
                        .sessionId(ping.getSessionId())
                        .userId(ping.getUserId())
                        .alertType(result.getAlertType())
                        .severity(result.getSeverity())
                        .severityScore(result.getSeverityScore())
                        .lastLat(ping.getLat())
                        .lastLng(ping.getLng())
                        .idempotencyKey(ping.getSessionId() + ":" + result.getAlertType() + ":" + (Instant.now().getEpochSecond() / 60))
                        .build();

                nodeApiClient.triggerAnomaly(request);
                
                // Usually we break after the highest severity anomaly is detected 
                // to prevent spamming multiple alerts for one ping.
                break;
            }
        }
    }
}
