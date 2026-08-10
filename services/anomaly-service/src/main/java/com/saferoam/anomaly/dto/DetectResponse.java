package com.saferoam.anomaly.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class DetectResponse {
    private double anomalyScore;
    private boolean isAnomaly;
    private String explanation;
}
