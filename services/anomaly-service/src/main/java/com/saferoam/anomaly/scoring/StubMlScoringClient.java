package com.saferoam.anomaly.scoring;

import com.fasterxml.jackson.databind.JsonNode;
import com.saferoam.anomaly.enums.AnomalyType;
import jakarta.annotation.PostConstruct;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

/**
 * STUB scoring client — active only when {@code anomaly.ml.scoring.enabled=false}.
 *
 * This is NOT a trained machine learning model. It returns deterministic rule-weighted
 * placeholder scores with {@code isStub = true}, {@code scoringMode = "stub"}, and
 * {@code confidence = 0.0} so downstream systems never treat stub output as real ML.
 */
@Slf4j
@Service
@ConditionalOnProperty(name = "anomaly.ml.scoring.enabled", havingValue = "false", matchIfMissing = true)
public class StubMlScoringClient implements MlScoringClient {

    @PostConstruct
    void warnStubActive() {
        log.warn("STUB SCORING ACTIVE: StubMlScoringClient is enabled (anomaly.ml.scoring.enabled=false). "
                + "Scores returned are deterministic heuristic stubs, NOT real ML predictions.");
    }

    @Override
    public ScoringResult score(JsonNode signal) {
        String typeHint = signal != null ? signal.path("_anomalyTypeHint").asText(null) : null;
        AnomalyType type = null;
        if (typeHint != null) {
            try {
                type = AnomalyType.valueOf(typeHint);
            } catch (IllegalArgumentException ignored) {
                // Unknown hint leaves anomalyType null
            }
        }

        double probability = 0.70;
        if (type != null) {
            probability = switch (type) {
                case HIGH_RISK_ZONE_ENTRY -> 0.92;
                case ROUTE_DEVIATION -> 0.85;
                case INACTIVITY_TIMEOUT -> 0.65;
                case SIGNAL_LOSS -> 0.50;
                case REPEATED_LOCATION_LOOP -> 0.75;
                default -> 0.70;
            };
        }

        ScoringResult result = ScoringResult.stub(probability, type);
        log.debug("STUB scoring ({}): type={} probability={} confidence=0.0 (not real ML)",
                result.modelName(), type, probability);
        return result;
    }
}
