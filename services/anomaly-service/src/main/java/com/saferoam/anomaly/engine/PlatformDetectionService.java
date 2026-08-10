package com.saferoam.anomaly.engine;

import com.saferoam.anomaly.dto.DetectRequest;
import com.saferoam.anomaly.dto.DetectResponse;
import com.saferoam.anomaly.model.AnomalyModel;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Optional;

@Service
public class PlatformDetectionService {

    private final ModelRegistryService modelRegistryService;

    @Autowired
    public PlatformDetectionService(ModelRegistryService modelRegistryService) {
        this.modelRegistryService = modelRegistryService;
    }

    public DetectResponse detect(DetectRequest request) {
        String modelId = request.getModelId();
        Optional<AnomalyModel> modelOpt = modelRegistryService.getModel(modelId);

        if (modelOpt.isEmpty()) {
            throw new IllegalArgumentException("Model not found: " + modelId);
        }

        AnomalyModel model = modelOpt.get();
        List<Double> metrics = request.getMetricValues();
        
        // Convert List<Double> to double[]
        double[] features = new double[metrics.size()];
        for (int i = 0; i < metrics.size(); i++) {
            features[i] = metrics.get(i);
        }

        boolean isAnomaly = model.isAnomaly(features);
        double score = model.predict(features);

        return DetectResponse.builder()
                .isAnomaly(isAnomaly)
                .anomalyScore(score)
                .explanation(isAnomaly ? "Metric values deviated significantly from the trained baseline." : "Normal behavior.")
                .build();
    }
}
