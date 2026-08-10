package com.saferoam.anomaly.dto.request;

import com.saferoam.anomaly.enums.Status;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.List;
import java.util.UUID;

@Schema(description = "Bulk status update for multiple anomaly events")
public record AnomalyBulkUpdateRequest(
        @NotEmpty(message = "ids must not be empty")
        @Size(max = 100, message = "Cannot bulk-update more than 100 anomalies at once")
        @Schema(description = "List of anomaly IDs to update (max 100)")
        List<UUID> ids,

        @NotNull(message = "status is required")
        Status status,

        String notes,
        String changedBy
) {}
