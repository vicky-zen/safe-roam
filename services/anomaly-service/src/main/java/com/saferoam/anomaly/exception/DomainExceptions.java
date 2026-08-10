package com.saferoam.anomaly.exception;

import com.saferoam.anomaly.enums.Status;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.ResponseStatus;

import java.util.UUID;

@ResponseStatus(HttpStatus.NOT_FOUND)
public class AnomalyNotFoundException extends RuntimeException {
    public AnomalyNotFoundException(UUID id) {
        super("Anomaly not found: " + id);
    }
}

class RuleNotFoundException extends RuntimeException {
    public RuleNotFoundException(UUID id) {
        super("Rule not found: " + id);
    }
}

class WebhookNotFoundException extends RuntimeException {
    public WebhookNotFoundException(UUID id) {
        super("Webhook not found: " + id);
    }
}

class InvalidStatusTransitionException extends RuntimeException {
    public InvalidStatusTransitionException(Status from, Status to) {
        super("Invalid status transition: %s → %s".formatted(from, to));
    }
}
