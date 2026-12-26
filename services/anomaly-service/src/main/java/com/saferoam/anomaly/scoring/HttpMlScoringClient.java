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
 * Active when {@code anomaly.ml.scoring.enabled=true}.
 * Calls {@code POST {ML_SCORING_URL}/score} with the signal payload.
 * On upstream failure, returns an explicitly labeled {@code stub_fallback} result.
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

            if (resp == null) {
                throw new IllegalStateException("Null response from ML service");
            }

            AnomalyType type = null;
            if (resp.anomalyType() != null) {
                try {
                    type = AnomalyType.valueOf(resp.anomalyType());
                } catch (IllegalArgumentException ignored) {
                    // Leave type null when ML service returns unrecognized label
                }
            }

            return ScoringResult.ml(resp.anomalyProbability(), type, resp.confidence(), resp.modelName());
        } catch (Exception e) {
            log.error("ML scoring call failed — returning explicitly labeled STUB fallback: {}", e.getMessage());
            return ScoringResult.stubFallback(0.5, null);
        }
    }

    private record MlResponse(double anomalyProbability, String anomalyType, double confidence, String modelName) {}
}
