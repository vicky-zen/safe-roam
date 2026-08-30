package com.saferoam.anomaly.exception;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.ResponseStatus;

import java.util.UUID;

@ResponseStatus(HttpStatus.NOT_FOUND)
public class AnomalyNotFoundException extends RuntimeException {
    public AnomalyNotFoundException(UUID id) {
        super("Anomaly not found: " + id);
    }
}
