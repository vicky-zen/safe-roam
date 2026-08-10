package com.saferoam.anomaly.dto.response;

import io.swagger.v3.oas.annotations.media.Schema;

import java.util.List;
import java.util.Map;

@Schema(description = "Aggregated anomaly statistics")
public record AnomalyStatsResponse(
        @Schema(description = "Total anomalies in the period") long total,
        @Schema(description = "Counts per severity level") Map<String, Long> bySeverity,
        @Schema(description = "Counts per anomaly type") Map<String, Long> byType,
        @Schema(description = "Resolution rate 0.0–1.0") double resolutionRate,
        @Schema(description = "Average resolution time in seconds") Double avgResolutionSeconds,
        @Schema(description = "Top entities by anomaly count") List<EntityCount> topEntities,
        @Schema(description = "Hourly trend for the last 24h") List<TrendPoint> trend
) {
    public record EntityCount(String entityId, long count) {}
    public record TrendPoint(String hour, long count) {}
}
