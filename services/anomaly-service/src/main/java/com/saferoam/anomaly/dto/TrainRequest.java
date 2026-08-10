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
public class TrainRequest {
    private String modelId;
    private String algorithm; // e.g. "IsolationForest", "LOF"
    private List<List<Double>> trainingData;
}
