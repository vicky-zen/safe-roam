package com.saferoam.anomaly.dto.response;

import com.fasterxml.jackson.databind.JsonNode;
import io.swagger.v3.oas.annotations.media.Schema;

import java.time.Instant;
import java.util.UUID;

@Schema(description = "Webhook registration response")
public record WebhookResponse(
        UUID id,
        String url,
        JsonNode events,
        boolean active,
        String description,
        Instant createdAt
) {}
