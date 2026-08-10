package com.saferoam.anomaly.controller;

import com.saferoam.anomaly.dto.LocationPing;
import com.saferoam.anomaly.engine.AnomalyDetectorService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/pings")
public class PingController {

    private final AnomalyDetectorService anomalyDetectorService;

    @Autowired
    public PingController(AnomalyDetectorService anomalyDetectorService) {
        this.anomalyDetectorService = anomalyDetectorService;
    }

    @PostMapping
    public ResponseEntity<String> ingestPing(@RequestBody LocationPing ping) {
        anomalyDetectorService.processPing(ping);
        return ResponseEntity.ok("Ping ingested");
    }
}
