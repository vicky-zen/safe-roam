package com.saferoam.anomaly.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AnomalyRequest {
    private String sessionId;
    private String userId;
    private String alertType;
    private String severity;
    private Integer severityScore;
    private Double lastLat;
    private Double lastLng;
    private String idempotencyKey;
}
