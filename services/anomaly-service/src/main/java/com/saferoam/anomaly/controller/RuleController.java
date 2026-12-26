package com.saferoam.anomaly.controller;

import com.saferoam.anomaly.dto.request.RuleCreateRequest;
import com.saferoam.anomaly.dto.response.RuleResponse;
import com.saferoam.anomaly.service.RuleService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/rules")
@Tag(name = "Rules", description = "Detection rule management")
@RequiredArgsConstructor
public class RuleController {

    private final RuleService ruleService;

    @GetMapping
    @Operation(summary = "List all detection rules")
    public ResponseEntity<List<RuleResponse>> list() {
        return ResponseEntity.ok(ruleService.listAll());
    }

    @PostMapping
    @Operation(summary = "Create a new detection rule")
    @PreAuthorize("hasAnyRole('INTERNAL_SERVICE','ADMIN')")
    public ResponseEntity<RuleResponse> create(@Valid @RequestBody RuleCreateRequest req) {
        return ResponseEntity.status(HttpStatus.CREATED).body(ruleService.create(req));
    }

    @PutMapping("/{id}")
    @Operation(summary = "Update a detection rule")
    @PreAuthorize("hasAnyRole('INTERNAL_SERVICE','ADMIN')")
    public ResponseEntity<RuleResponse> update(
            @PathVariable UUID id,
            @Valid @RequestBody RuleCreateRequest req
    ) {
        return ResponseEntity.ok(ruleService.update(id, req));
    }

    @PatchMapping("/{id}/toggle")
    @Operation(summary = "Enable or disable a rule")
    @PreAuthorize("hasAnyRole('INTERNAL_SERVICE','ADMIN')")
    public ResponseEntity<RuleResponse> toggle(@PathVariable UUID id) {
        return ResponseEntity.ok(ruleService.toggle(id));
    }
}
