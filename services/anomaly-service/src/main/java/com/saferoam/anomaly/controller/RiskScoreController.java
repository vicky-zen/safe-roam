package com.saferoam.anomaly.controller;

import com.saferoam.anomaly.dto.response.RiskScoreResponse;
import com.saferoam.anomaly.enums.EntityType;
import com.saferoam.anomaly.risk.RiskScoreCalculator;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/entities")
@Tag(name = "Risk Score", description = "Entity risk score")
@RequiredArgsConstructor
public class RiskScoreController {

    private final RiskScoreCalculator riskScoreCalculator;

    @GetMapping("/{entityId}/risk-score")
    @Operation(summary = "Get the current risk score for an entity")
    public ResponseEntity<RiskScoreResponse> getRiskScore(
            @PathVariable String entityId,
            @RequestParam(defaultValue = "USER") EntityType entityType
    ) {
        return ResponseEntity.ok(riskScoreCalculator.getScore(entityId, entityType));
    }
}
