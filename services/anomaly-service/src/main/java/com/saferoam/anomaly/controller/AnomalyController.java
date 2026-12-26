package com.saferoam.anomaly.controller;

import com.saferoam.anomaly.dto.request.AnomalyBulkUpdateRequest;
import com.saferoam.anomaly.dto.request.AnomalyUpdateRequest;
import com.saferoam.anomaly.dto.response.AnomalyDetailResponse;
import com.saferoam.anomaly.dto.response.AnomalyEventResponse;
import com.saferoam.anomaly.dto.response.AnomalyStatsResponse;
import com.saferoam.anomaly.enums.AnomalyType;
import com.saferoam.anomaly.enums.EntityType;
import com.saferoam.anomaly.enums.Severity;
import com.saferoam.anomaly.enums.Status;
import com.saferoam.anomaly.service.AnomalyService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/anomalies")
@Tag(name = "Anomalies", description = "Anomaly event management")
@RequiredArgsConstructor
public class AnomalyController {

    private final AnomalyService anomalyService;

    @GetMapping
    @Operation(summary = "List anomaly events with filters and pagination")
    public ResponseEntity<Page<AnomalyEventResponse>> list(
            @RequestParam(required = false) String entityId,
            @RequestParam(required = false) EntityType entityType,
            @RequestParam(required = false) Severity severity,
            @RequestParam(required = false) Status status,
            @RequestParam(required = false) AnomalyType anomalyType,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant to,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int limit,
            @RequestParam(required = false) String sortBy
    ) {
        return ResponseEntity.ok(anomalyService.list(
                entityId, entityType, severity, status, anomalyType, from, to, page, limit, sortBy));
    }

    @GetMapping("/stats")
    @Operation(summary = "Get aggregated anomaly statistics")
    public ResponseEntity<AnomalyStatsResponse> stats(
            @RequestParam(defaultValue = "24") @Parameter(description = "Look-back period in hours") int hours
    ) {
        return ResponseEntity.ok(anomalyService.getStats(hours));
    }

    @GetMapping("/{id}")
    @Operation(summary = "Get full anomaly detail including status history")
    public ResponseEntity<AnomalyDetailResponse> getDetail(@PathVariable UUID id) {
        return ResponseEntity.ok(anomalyService.getDetail(id));
    }

    @PatchMapping("/{id}")
    @Operation(summary = "Update anomaly status (validates state machine transitions)")
    @PreAuthorize("hasAnyRole('INTERNAL_SERVICE','ADMIN','RESPONDER')")
    public ResponseEntity<AnomalyEventResponse> update(
            @PathVariable UUID id,
            @Valid @RequestBody AnomalyUpdateRequest req
    ) {
        return ResponseEntity.ok(anomalyService.update(id, req));
    }

    @PatchMapping("/bulk")
    @Operation(summary = "Bulk update anomaly status (max 100)")
    @PreAuthorize("hasAnyRole('INTERNAL_SERVICE','ADMIN','RESPONDER')")
    public ResponseEntity<Map<String, Object>> bulkUpdate(
            @Valid @RequestBody AnomalyBulkUpdateRequest req
    ) {
        int updated = anomalyService.bulkUpdate(req);
        return ResponseEntity.ok(Map.of("updated", updated, "status", req.status()));
    }
}
