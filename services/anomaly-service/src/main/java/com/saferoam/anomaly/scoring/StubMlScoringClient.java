package com.saferoam.anomaly.scoring;

import com.fasterxml.jackson.databind.JsonNode;
import com.saferoam.anomaly.enums.AnomalyType;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

/**
 * Stub ML scoring client — used when ml.scoring.enabled=false.
 * Returns a fixed moderate score so the processor pipeline always completes.
 * The anomaly type is derived from the first matched rule (passed in metadata).
 */
@Slf4j
@Service
@ConditionalOnProperty(name = "anomaly.ml.scoring.enabled", havingValue = "false", matchIfMissing = true)
public class StubMlScoringClient implements MlScoringClient {

    private static final double STUB_PROBABILITY = 0.75;
    private static final double STUB_CONFIDENCE  = 1.0;

    @Override
    public ScoringResult score(JsonNode signal) {
        String typeHint = signal.path("_anomalyTypeHint").asText(null);
        AnomalyType type = null;
        if (typeHint != null) {
            try { type = AnomalyType.valueOf(typeHint); } catch (Exception ignored) {}
        }

        // T30: Rule-weighted interim scoring instead of flat 0.75 constant
        double probability = 0.70;
        if (type != null) {
            switch (type) {
                case UNSAFE_ZONE_ENTRY -> probability = 0.92;
                case OFF_ROUTE          -> probability = 0.85;
                case PROLONGED_STOP     -> probability = 0.65;
                case LOSS_OF_SIGNAL     -> probability = 0.50;
                case LATE_ARRIVAL       -> probability = 0.75;
                default                 -> probability = 0.70;
            }
        }

        log.debug("StubMlScoringClient scored type {} as {}", type, probability);
        return new ScoringResult(probability, type, 0.95);
    }
}
