package com.saferoam.anomaly.scoring;

import com.fasterxml.jackson.databind.JsonNode;
import com.saferoam.anomaly.enums.AnomalyType;

/**
 * Contract for the ML scoring integration.
 * Two implementations exist:
 *   - StubMlScoringClient  — deterministic stub for dev/test
 *   - HttpMlScoringClient  — real HTTP call to the Python scoring service
 */
public interface MlScoringClient {

    /**
     * @param signal  the raw signal payload
     * @return scoring result with anomaly probability and type
     */
    ScoringResult score(JsonNode signal);
}
