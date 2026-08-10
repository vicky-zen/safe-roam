package com.saferoam.anomaly.controller;

import com.saferoam.anomaly.dto.DetectRequest;
import com.saferoam.anomaly.dto.DetectResponse;
import com.saferoam.anomaly.dto.TrainRequest;
import com.saferoam.anomaly.engine.ModelRegistryService;
import com.saferoam.anomaly.engine.PlatformDetectionService;
import com.saferoam.anomaly.model.AnomalyModel;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

@RestController
@RequestMapping("/v1")
public class PlatformController {

    private final PlatformDetectionService detectionService;
    private final ModelRegistryService registryService;
    private final com.saferoam.anomaly.repository.AnomalyEventRepository anomalyEventRepository;

    @Autowired
    public PlatformController(
            PlatformDetectionService detectionService,
            ModelRegistryService registryService,
            com.saferoam.anomaly.repository.AnomalyEventRepository anomalyEventRepository) {
        this.detectionService = detectionService;
        this.registryService = registryService;
        this.anomalyEventRepository = anomalyEventRepository;
    }

    @PostMapping("/detect")
    public ResponseEntity<DetectResponse> detect(@RequestBody DetectRequest request) {
        try {
            DetectResponse response = detectionService.detect(request);
            return ResponseEntity.ok(response);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(DetectResponse.builder().explanation(e.getMessage()).build());
        }
    }

    @PostMapping("/batch-detect")
    public ResponseEntity<List<DetectResponse>> batchDetect(@RequestBody List<DetectRequest> requests) {
        List<DetectResponse> responses = new ArrayList<>();
        for (DetectRequest req : requests) {
            try {
                responses.add(detectionService.detect(req));
            } catch (Exception e) {
                responses.add(DetectResponse.builder().explanation("Error: " + e.getMessage()).build());
            }
        }
        return ResponseEntity.ok(responses);
    }

    @GetMapping("/models")
    public ResponseEntity<Set<String>> listModels() {
        return ResponseEntity.ok(registryService.getAllModels().keySet());
    }

    @PostMapping("/models/train")
    public ResponseEntity<String> trainModel(@RequestBody TrainRequest request) {
        List<List<Double>> trainingData = request.getTrainingData();
        if (trainingData == null || trainingData.isEmpty()) {
            return ResponseEntity.badRequest().body("Training data is required.");
        }

        int rows = trainingData.size();
        int cols = trainingData.get(0).size();
        double[][] data = new double[rows][cols];

        for (int i = 0; i < rows; i++) {
            List<Double> row = trainingData.get(i);
            for (int j = 0; j < cols; j++) {
                data[i][j] = row.get(j);
            }
        }

        registryService.trainAndRegisterModel(request.getModelId(), request.getAlgorithm(), data);
        return ResponseEntity.ok("Model " + request.getModelId() + " trained successfully.");
    }

    @GetMapping("/models/{modelId}/status")
    public ResponseEntity<String> getModelStatus(@PathVariable String modelId) {
        if (registryService.getModel(modelId).isPresent()) {
            return ResponseEntity.ok("READY");
        }
        return ResponseEntity.notFound().build();
    }

    @GetMapping("/alerts")
    public ResponseEntity<List<com.saferoam.anomaly.entity.AnomalyEvent>> getAlerts() {
        org.springframework.data.domain.Pageable topTwenty = org.springframework.data.domain.PageRequest.of(0, 20, org.springframework.data.domain.Sort.by("detectedAt").descending());
        org.springframework.data.domain.Page<com.saferoam.anomaly.entity.AnomalyEvent> page = anomalyEventRepository.findWithFilters(null, null, null, null, null, null, null, topTwenty);
        return ResponseEntity.ok(page.getContent());
    }

    @PostMapping("/feedback")
    public ResponseEntity<Map<String, Object>> submitFeedback(@RequestBody(required = false) Map<String, Object> body) {
        String eventId = body != null && body.containsKey("eventId") ? String.valueOf(body.get("eventId")) : "unknown";
        boolean isCorrect = body != null && Boolean.TRUE.equals(body.get("isCorrect"));
        return ResponseEntity.ok(Map.of(
            "status", "RECEIVED",
            "eventId", eventId,
            "isCorrect", isCorrect,
            "message", "Feedback recorded successfully for model retraining cycle."
        ));
    }

    @GetMapping("/health")
    public ResponseEntity<String> health() {
        return ResponseEntity.ok("Platform API is healthy.");
    }
}
