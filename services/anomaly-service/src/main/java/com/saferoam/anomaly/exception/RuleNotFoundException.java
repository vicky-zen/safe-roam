package com.saferoam.anomaly.exception;

import java.util.UUID;

public class RuleNotFoundException extends RuntimeException {
    public RuleNotFoundException(UUID id) {
        super("Rule not found: " + id);
    }
}
