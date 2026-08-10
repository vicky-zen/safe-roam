package com.saferoam.anomaly.dto.request;

import com.saferoam.anomaly.enums.Status;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotNull;

@Schema(description = "Request to update an anomaly event status")
public record AnomalyUpdateRequest(
        @NotNull(message = "status is required")
        @Schema(description = "New status", example = "ACKNOWLEDGED")
        Status status,

        @Schema(description = "Optional notes about the status change")
        String notes,

        @Schema(description = "User making the change")
        String changedBy
) {}
