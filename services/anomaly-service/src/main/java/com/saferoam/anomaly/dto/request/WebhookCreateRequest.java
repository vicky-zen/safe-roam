package com.saferoam.anomaly.dto.request;

import com.fasterxml.jackson.databind.JsonNode;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

@Schema(description = "Request to register a new webhook endpoint")
public record WebhookCreateRequest(
        @NotBlank(message = "url is required")
        @Pattern(regexp = "^https?://.+", message = "url must be a valid HTTP(S) URL")
        String url,

        @NotBlank(message = "secret is required")
        @Size(min = 16, message = "secret must be at least 16 characters")
        @Schema(description = "HMAC signing secret (min 16 chars)")
        String secret,

        @Schema(description = "Event types to subscribe to", example = "[\"anomaly.created\"]")
        JsonNode events,

        @Size(max = 255)
        String description
) {}
