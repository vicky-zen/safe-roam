package com.saferoam.anomaly.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class DetectRequest {
    private String timestamp;
    private List<Double> metricValues;
    private String modelId;
}
