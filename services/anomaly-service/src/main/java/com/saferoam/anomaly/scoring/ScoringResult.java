package com.saferoam.anomaly.scoring;

import com.saferoam.anomaly.enums.AnomalyType;

/**
 * Immutable result from anomaly scoring.
 *
 * Stub results are explicitly tagged with {@code isStub = true}, a {@code scoringMode}
 * of {@code "stub"} or {@code "stub_fallback"}, and a clearly labeled {@code modelName}
 * so callers and persisted events never mistake heuristic placeholders for real ML output.
 *
 * @param anomalyProbability probability 0.0–1.0 that this signal is anomalous
 * @param anomalyType        the predicted anomaly type (may be null)
 * @param confidence         calibrated model confidence 0.0–1.0 (0.0 for uncalibrated stubs)
 * @param isStub             true when produced by a stub or fallback rather than a real ML model
 * @param scoringMode        {@code "stub"}, {@code "stub_fallback"}, or {@code "ml_http"}
 * @param modelName          identifier of the model or stub heuristic used
 */
public record ScoringResult(
        double anomalyProbability,
        AnomalyType anomalyType,
        double confidence,
        boolean isStub,
        String scoringMode,
        String modelName
) {
    public static final String MODE_STUB = "stub";
    public static final String MODE_STUB_FALLBACK = "stub_fallback";
    public static final String MODE_ML_HTTP = "ml_http";

    public static final String MODEL_STUB_HEURISTIC = "stub-rule-heuristic-v0";
    public static final String MODEL_STUB_FALLBACK = "stub-fallback-v0";

    public static ScoringResult stub(double probability, AnomalyType anomalyType) {
        return new ScoringResult(probability, anomalyType, 0.0, true, MODE_STUB, MODEL_STUB_HEURISTIC);
    }

    public static ScoringResult stubFallback(double probability, AnomalyType anomalyType) {
        return new ScoringResult(probability, anomalyType, 0.0, true, MODE_STUB_FALLBACK, MODEL_STUB_FALLBACK);
    }

    public static ScoringResult ml(double probability, AnomalyType anomalyType, double confidence, String modelName) {
        return new ScoringResult(
                probability,
                anomalyType,
                confidence,
                false,
                MODE_ML_HTTP,
                modelName != null && !modelName.isBlank() ? modelName : "ml-http-v1");
    }

    public boolean isAnomaly(double threshold) {
        return anomalyProbability >= threshold;
    }
}
