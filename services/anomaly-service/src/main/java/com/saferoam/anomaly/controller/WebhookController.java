package com.saferoam.anomaly.controller;

import com.saferoam.anomaly.dto.request.WebhookCreateRequest;
import com.saferoam.anomaly.dto.response.WebhookResponse;
import com.saferoam.anomaly.service.WebhookService;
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
@RequestMapping("/api/v1/webhooks")
@Tag(name = "Webhooks", description = "Webhook subscription management")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('INTERNAL_SERVICE','ADMIN')")
public class WebhookController {

    private final WebhookService webhookService;

    @GetMapping
    @Operation(summary = "List all webhook registrations")
    public ResponseEntity<List<WebhookResponse>> list() {
        return ResponseEntity.ok(webhookService.listAll());
    }

    @PostMapping
    @Operation(summary = "Register a new webhook endpoint")
    public ResponseEntity<WebhookResponse> create(@Valid @RequestBody WebhookCreateRequest req) {
        return ResponseEntity.status(HttpStatus.CREATED).body(webhookService.create(req));
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "Delete a webhook registration")
    public ResponseEntity<Void> delete(@PathVariable UUID id) {
        webhookService.delete(id);
        return ResponseEntity.noContent().build();
    }
}
