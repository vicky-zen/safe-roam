package com.saferoam.anomaly.scoring;

import com.saferoam.anomaly.enums.AnomalyType;

/**
 * Immutable result from the ML scoring service.
 *
 * @param anomalyProbability  probability 0.0–1.0 that this signal is anomalous
 * @param anomalyType         the predicted anomaly type (may be null for stub)
 * @param confidence          confidence in the prediction 0.0–1.0
 */
public record ScoringResult(
        double anomalyProbability,
        AnomalyType anomalyType,
        double confidence
) {
    public boolean isAnomaly(double threshold) {
        return anomalyProbability >= threshold;
    }
}
