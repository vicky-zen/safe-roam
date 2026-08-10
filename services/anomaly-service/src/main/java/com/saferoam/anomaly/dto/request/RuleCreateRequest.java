package com.saferoam.anomaly.dto.request;

import com.fasterxml.jackson.databind.JsonNode;
import com.saferoam.anomaly.enums.AnomalyType;
import com.saferoam.anomaly.enums.Severity;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.*;

@Schema(description = "Request to create a new detection rule")
public record RuleCreateRequest(
        @NotBlank(message = "name is required")
        @Size(max = 255)
        String name,

        String description,

        @NotNull(message = "anomalyType is required")
        AnomalyType anomalyType,

        @NotNull(message = "conditions array is required")
        JsonNode conditions,

        @NotNull(message = "severity is required")
        Severity severity,

        @Min(0) @Max(86400)
        Integer cooldownSeconds,

        JsonNode entityTypes,

        @Min(1) @Max(1000)
        Integer priority
) {}
