package com.saferoam.anomaly.scoring;

import com.fasterxml.jackson.databind.JsonNode;
import com.saferoam.anomaly.enums.AnomalyType;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClient;

import java.time.Duration;

/**
 * Real HTTP ML scoring client.
 * Active when ml.scoring.enabled=true.
 * Calls POST {ML_SCORING_URL}/score with the signal payload.
 */
@Slf4j
@Service
@ConditionalOnProperty(name = "anomaly.ml.scoring.enabled", havingValue = "true")
@RequiredArgsConstructor
public class HttpMlScoringClient implements MlScoringClient {

    private final WebClient.Builder webClientBuilder;

    @Value("${anomaly.ml.scoring.url:http://localhost:5000}")
    private String baseUrl;

    @Value("${anomaly.ml.scoring.timeout-ms:3000}")
    private long timeoutMs;

    @Override
    public ScoringResult score(JsonNode signal) {
        try {
            MlResponse resp = webClientBuilder.baseUrl(baseUrl).build()
                    .post()
                    .uri("/score")
                    .bodyValue(signal)
                    .retrieve()
                    .bodyToMono(MlResponse.class)
                    .timeout(Duration.ofMillis(timeoutMs))
                    .block();

            if (resp == null) throw new IllegalStateException("Null response from ML service");

            AnomalyType type = null;
            try { type = AnomalyType.valueOf(resp.anomalyType()); } catch (Exception ignored) {}

            return new ScoringResult(resp.anomalyProbability(), type, resp.confidence());
        } catch (Exception e) {
            log.error("ML scoring call failed — falling back to stub: {}", e.getMessage());
            return new ScoringResult(0.5, null, 0.5);
        }
    }

    private record MlResponse(double anomalyProbability, String anomalyType, double confidence) {}
}
