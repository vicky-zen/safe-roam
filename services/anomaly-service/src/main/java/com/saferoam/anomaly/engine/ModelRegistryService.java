package com.saferoam.anomaly.engine;

import com.saferoam.anomaly.model.AnomalyModel;
import com.saferoam.anomaly.model.IsolationForestModel;
import com.saferoam.anomaly.model.LofModel;
import org.springframework.stereotype.Service;

import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class ModelRegistryService {

    // Simple in-memory registry for trained models
    private final Map<String, AnomalyModel> models = new ConcurrentHashMap<>();

    public AnomalyModel trainAndRegisterModel(String modelId, String algorithm, double[][] data) {
        AnomalyModel model;
        if ("LOF".equalsIgnoreCase(algorithm)) {
            model = new LofModel();
        } else {
            // Default to Isolation Forest
            model = new IsolationForestModel();
        }
        
        model.train(data);
        models.put(modelId, model);
        return model;
    }

    public Optional<AnomalyModel> getModel(String modelId) {
        return Optional.ofNullable(models.get(modelId));
    }
    
    public Map<String, AnomalyModel> getAllModels() {
        return models;
    }
}
